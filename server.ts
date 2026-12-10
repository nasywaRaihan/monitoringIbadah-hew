import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.join(__dirname, 'dist');

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const HOST = '0.0.0.0';

function getAiClient(apiVersion?: string): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      timeout: 22000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const modelCooldownUntil = new Map<string, number>();

function isQuotaError(errMsg: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota exceeded|rate[- ]?limit/i.test(errMsg);
}

function parseRetryDelayMs(errMsg: string): number {
  const secMatch = errMsg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    if (!Number.isNaN(secs) && secs > 0) {
      return Math.min(secs * 1000, 6 * 60 * 60 * 1000);
    }
  }
  return 15 * 60 * 1000;
}

function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldownIfQuota(model: string, errMsg: string): boolean {
  if (!isQuotaError(errMsg)) return false;
  modelCooldownUntil.set(model, Date.now() + parseRetryDelayMs(errMsg));
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get(['/healthz', '/_health', '/live'], (_req, res) => {
    res.status(200).type('text/plain').send('OK');
  });

  // 1. Acoustic Phonetic Audio + Harakat Evaluation Endpoint
  app.post('/api/tilawah/evaluate-audio', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        surahName = '',
        targetWords = [],
        browserTranscript = '',
        userRole = '',
        isHxSession,
        readingMode = 'quran',
        allowEndWaqaf,
      } = req.body || {};

      const isHxPriority =
        typeof isHxSession === 'boolean'
          ? isHxSession
          : !userRole || userRole === 'dept-hx' || userRole === 'hq-admin';
      const isIqroMode = isHxPriority && readingMode === 'iqro';
      const iqroAllowsEndWaqaf = Boolean(allowEndWaqaf);

      const aiBeta = getAiClient('v1beta');
      const aiV1 = getAiClient();
      if (!aiBeta || !aiV1) {
        res.status(503).json({
          error: 'GEMINI_API_KEY belum tersedia di server.',
          fallbackToLocal: true,
        });
        return;
      }

      if (!audioBase64 || !Array.isArray(targetWords) || targetWords.length === 0) {
        res.status(400).json({
          error: 'Data audio atau daftar kata target tidak lengkap.',
          fallbackToLocal: true,
        });
        return;
      }

      // Strip data URL prefix if present (e.g. "data:audio/wav;base64,...")
      const cleanBase64 = (String(audioBase64).includes(',')
        ? String(audioBase64).split(',')[1]
        : String(audioBase64)
      ).trim();

      if (!cleanBase64 || cleanBase64.length < 32) {
        res.status(400).json({
          error: 'File rekaman audio kosong atau terpotong. Silakan rekam ulang.',
          fallbackToLocal: true,
        });
        return;
      }

      const rawMime = String(mimeType).split(';')[0].trim().toLowerCase();
      let cleanMimeType = rawMime || 'audio/webm';
      if (cleanMimeType === 'video/mp4' || cleanMimeType === 'audio/x-m4a' || cleanMimeType === 'audio/m4a') {
        cleanMimeType = 'audio/mp4';
      } else if (cleanMimeType === 'audio/x-wav' || cleanMimeType === 'audio/wave') {
        cleanMimeType = 'audio/wav';
      } else if (!cleanMimeType.startsWith('audio/')) {
        cleanMimeType = 'audio/webm';
      }

      const audioInlinePart = {
        inlineData: {
          mimeType: cleanMimeType,
          data: cleanBase64,
        },
      };

      const traceLog: string[] = [
        `role=${isHxPriority ? 'hx' : String(userRole || 'member')}`,
        `mode=${isIqroMode ? 'iqro' : 'quran'}`,
        `mime=${cleanMimeType}`,
        `b64=${cleanBase64.length}`,
      ];

      // Stage 1: Blind Speech Transcription
      // - Dept HX prioritizes gemini-3.5-transcribe (25/day), automatically switching to flash-lite -> hydrogen on quota/error
      // - Non-HX roles (employees/ustadz) go directly to flash-lite -> hydrogen to preserve HX's 3.5-transcribe daily quota
      let sttText = '';
      let sttSucceeded = false;
      let sttErrMsg = '';
      let sttHitQuota = false;
      let sttSwitchedDueToDailyLimit = false;
      const cleanBrowserTranscript = String(browserTranscript || '').trim();

      const sttPrompt35 = isIqroMode
        ? 'Audio ini adalah latihan membaca Iqro (bisa berupa huruf hijaiyah tunggal seperti أَ بَ تَ، suku kata pendek, atau kata Arab dasar). Transkripsikan hanya huruf/kata Arab beserta harakat yang benar-benar terdengar diucapkan secara berurutan, pisahkan dengan spasi, tanpa mengubahnya menjadi ayat Al-Qur\'an atau kata lain. Jika hening atau hanya noise, kembalikan string kosong.'
        : 'Transkripsikan hanya kata-kata bahasa Arab yang benar-benar terdengar diucapkan dalam rekaman audio ini. Dilarang mengoreksi otomatis atau menambah kata yang tidak terdengar. Jika audio hening, hanya noise, atau tidak ada ucapan bahasa Arab yang jelas, kembalikan string kosong.';

      const sttPromptGeneral = isIqroMode
        ? 'Audio ini berisi latihan bacaan Iqro (huruf hijaiyah tunggal, suku kata berharakat, mad, tanwin, sukun, atau tasydid). Transkripsikan persis huruf atau kata Arab beserta harakatnya yang benar-benar terdengar diucapkan secara berurutan (dipisah spasi) apa adanya tanpa auto-correct atau mengarang menjadi ayat Al-Qur\'an. Jika hening/noise, kembalikan string kosong "". Keluarkan hanya teks Arab.'
        : 'Transkripsikan kata-kata bahasa Arab yang benar-benar diucapkan dalam audio ini lengkap dengan harakatnya apa adanya tanpa auto-correct. Jika audio hanya hening atau noise tanpa ucapan manusia yang jelas, kembalikan string kosong "". Keluarkan hanya teks Arab.';

      const allSttAttempts: Array<{
        key: string;
        client: GoogleGenAI;
        model: string;
        useThinking: boolean;
        timeoutMs: number;
        promptText: string;
      }> = [
        {
          key: 'stt-3.5',
          client: aiBeta,
          model: 'gemini-3.5-transcribe',
          useThinking: false,
          timeoutMs: 9000,
          promptText: sttPrompt35,
        },
        {
          key: 'stt-lite',
          client: aiV1,
          model: 'gemini-3.1-flash-lite',
          useThinking: false,
          timeoutMs: 11000,
          promptText: sttPromptGeneral,
        },
        {
          key: 'stt-hydrogen',
          client: aiV1,
          model: 'gemini-4-hydrogen',
          useThinking: true,
          timeoutMs: 12000,
          promptText: sttPromptGeneral,
        },
      ];

      const sttAttempts = isHxPriority
        ? allSttAttempts
        : allSttAttempts.filter((a) => a.model !== 'gemini-3.5-transcribe');

      for (const attempt of sttAttempts) {
        if (isModelInCooldown(attempt.model)) {
          if (attempt.model === 'gemini-3.5-transcribe') {
            sttSwitchedDueToDailyLimit = true;
          }
          traceLog.push(`${attempt.key}:cooldown`);
          continue;
        }
        const tAttempt = Date.now();
        try {
          const sttResp = await withTimeout(
            attempt.client.models.generateContent({
              model: attempt.model,
              contents: {
                parts: [audioInlinePart, { text: attempt.promptText }],
              },
              ...(attempt.useThinking
                ? { config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } }
                : {}),
            }),
            attempt.timeoutMs,
            attempt.key
          );
          sttText = (sttResp.text ?? '').trim();
          sttSucceeded = true;
          traceLog.push(`${attempt.key}:ok(${Date.now() - tAttempt}ms,len=${sttText.length})`);
          break;
        } catch (err: any) {
          const msg = err?.message || String(err);
          const isQuota = markModelCooldownIfQuota(attempt.model, msg);
          if (isQuota) {
            sttHitQuota = true;
            if (attempt.model === 'gemini-3.5-transcribe') {
              sttSwitchedDueToDailyLimit = true;
            }
          }
          sttErrMsg = msg;
          traceLog.push(`${attempt.key}:${isQuota ? '429' : 'err'}(${Date.now() - tAttempt}ms)`);
          if (!isQuota) {
            console.warn(`[Tilawah ${attempt.key} Warning]:`, msg);
          }
        }
      }

      const modeInfo = sttSwitchedDueToDailyLimit
        ? {
            engineTier: 'backup' as const,
            usedFallbackModel: true,
            fallbackReason: 'daily_quota_switched' as const,
            userNotice:
              'Batas pemakaian mesin pengenal suara utama hari ini (25 kali) sudah tercapai, sehingga bacaan ini otomatis diperiksa menggunakan mesin cadangan. Penilaian harakat, makhraj, dan tajwid tetap berjalan akurat.',
          }
        : {
            engineTier: isHxPriority ? ('primary' as const) : ('standard' as const),
            usedFallbackModel: false,
            userNotice: '',
          };

      if (sttSucceeded && !sttText && !cleanBrowserTranscript) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: '',
          useLocalAlignmentWithTranscript: true,
          modeInfo,
        });
        return;
      }

      if (!sttSucceeded && !cleanBrowserTranscript) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        if (sttHitQuota) {
          res.status(429).json({
            error:
              'Batas pemakaian pemeriksaan suara otomatis untuk hari ini sudah penuh. Rekaman suara Anda masih tersimpan aman—silakan coba tekan tombol "Analisis Ulang Rekaman Ini" beberapa saat lagi atau lanjutkan kembali esok hari saat batas harian pulih.',
            fallbackToLocal: true,
            isQuotaExhausted: true,
          });
          return;
        }
        res.status(500).json({
          error: sttErrMsg || 'Gagal memproses rekaman audio di server.',
          fallbackToLocal: true,
        });
        return;
      }

      const effectiveSpokenAnchor = sttText || cleanBrowserTranscript;

      if (!effectiveSpokenAnchor) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: '',
          useLocalAlignmentWithTranscript: true,
          modeInfo,
        });
        return;
      }

      // For long surah ranges (>120 words), return verified transcript directly for deterministic sequential word-by-word evaluation
      if (!isIqroMode && targetWords.length > 120) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: effectiveSpokenAnchor,
          useLocalAlignmentWithTranscript: true,
          modeInfo,
        });
        return;
      }

      // Stage 2: Fast Acoustic Harakat & Tajwid Evaluator (gemini-3.1-flash-lite primary, ~1.5-2.5s)
      // Anchored strictly with effectiveSpokenAnchor so target words NOT spoken in audio are NEVER hallucinated.
      const targetIndexedList = targetWords
        .map((w: string, i: number) => `${i + 1}. "${w}"`)
        .join('\n');

      const prompt = isIqroMode
        ? `Anda adalah evaluator bacaan Iqro (huruf hijaiyah, makhraj dasar, harakat, mad pendek/panjang, tanwin, sukun, dan tasydid) yang sangat teliti, sabar, dan objektif.
Dengarkan rekaman suara peserta ini butir demi butir dan harakat demi harakat (Fathah َ = a, Kasrah ِ = i, Dhammah ُ = u, Fathatain ً = an, Kasratain ٍ = in, Dhammatain ٌ = un, Sukun ْ, Tasydid ّ, serta panjang/mad 2 harakat).

Target Materi Iqro (${surahName}):
${targetIndexedList}

Transkripsi Suara Aktual dari Mesin Pengenal Suara (Jangkar Bunyi yang Terdengar):
"${effectiveSpokenAnchor}"

ATURAN KETAT EVALUASI IQRO:
1. Bandingkan suara audio secara langsung (bersama jangkar transkripsi aktual) secara berurutan terhadap ${targetWords.length} butir target Iqro di atas.
2. JIKA ada butir target yang TIDAK diucapkan dalam rekaman audio (terutama butir di tengah/akhir yang dilewati), WAJIB isi "kata_terbaca": "-" dan "status": "terlewat"! DILARANG KERAS menebak atau menganggap butir terlewat sebagai "benar".
3. Untuk butir yang terdengar diucapkan, dengarkan pelafalan huruf hijaiyah & harakatnya pada audio secara langsung:
   - Perhatikan ketepatan makhraj huruf yang sering tertukar (misalnya أ vs ع, ح vs خ vs هـ, س vs ش vs ص, ذ vs ز vs ظ, ت vs ط, د vs ض, ق vs ك).
   - Perhatikan ketepatan harakat (misal fathah vs kasrah vs dhammah, tanwin, sukun, tasydid, atau panjang 2 harakat).
   - ${iqroAllowsEndWaqaf ? 'Materi ini melatih waqaf: jika butir terakhir diakhiri sukun waqaf yang tepat, nilai "benar".' : 'Pada latihan Iqro ini, semua butir (termasuk butir terakhir) harus dibaca sesuai harakat tertulisnya (jangan disukunkan jika berharakat hidup).'}
   - Tulis "kata_terbaca" dengan huruf & harakat Arab persis sesuai bunyi yang terdengar (jangan auto-correct).
4. Berikan "catatan_kesalahan" dalam bahasa Indonesia yang santun, ringkas, dan mudah dipahami pemula jika status "salah" atau "terlewat" (kosongkan "" jika "benar").
5. Array "detail_kata" HARUS memiliki tepat ${targetWords.length} item berurutan dari nomor 1 hingga ${targetWords.length}.`
        : `Anda adalah sistem evaluator bacaan Al-Qur'an (Tartil, Makhraj & Harakat) yang sangat teliti dan objektif.
Dengarkan rekaman suara pengguna ini kata demi kata dan harakat demi harakat (Fathah َ, Kasrah ِ, Dhammah ُ, Fathatain ً, Kasratain ٍ, Dhammatain ٌ, Sukun ْ, Tasydid ّ).

Target Bacaan (${surahName}):
${targetIndexedList}

Transkripsi Suara Aktual dari Mesin Pengenal Suara (Jangkar Kata yang Benar-Benar Terdengar):
"${effectiveSpokenAnchor}"

ATURAN KETAT ANTI-HALUSINASI & ANTI-AUTO-CORRECT:
1. Bandingkan suara audio dan jangkar transkripsi aktual secara berurutan terhadap ${targetWords.length} kata target.
2. JIKA ada kata target yang TIDAK terdengar pada audio / tidak ada pada jangkar transkripsi aktual (terutama kata di akhir atau tengah yang dilewati pengguna), WAJIB isi "kata_terbaca": "-" dan "status": "terlewat"! DILARANG KERAS menebak atau menganggap kata terlewat sebagai "benar".
3. Untuk kata yang terdengar, dengarkan vokal/harakat & makhraj pada audio secara langsung dan tulis "kata_terbaca" dengan harakat apa adanya sesuai bunyi yang diucapkan (jangan auto-correct jika salah harakat atau tertukar huruf).
4. Catatan Waqaf: Jika kata berada di akhir ayat dan berhenti dengan harakat sukun sesuai kaidah waqaf (misal النَّاسِ -> النَّاسْ), itu BENAR. Namun jika salah harakat hidup (misal kasrah menjadi fathah/dhammah) atau tertukar huruf, WAJIB nilai "salah" dengan catatan bahasa Indonesia yang santun dan ringkas.
5. Array "detail_kata" HARUS memiliki tepat ${targetWords.length} item berurutan dari nomor 1 hingga ${targetWords.length}.`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          transkripsi_berharakat: {
            type: Type.STRING,
            description:
              'Transkripsi bahasa Arab lengkap dengan harakat persis seperti yang diucapkan pengguna dalam audio.',
          },
          detail_kata: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                kata_target: { type: Type.STRING },
                kata_terbaca: { type: Type.STRING },
                status: { type: Type.STRING },
                catatan_kesalahan: { type: Type.STRING },
              },
              required: ['kata_target', 'kata_terbaca', 'status', 'catatan_kesalahan'],
            },
          },
          ringkasan_saran: {
            type: Type.STRING,
            description: 'Saran perbaikan singkat dan santun dalam bahasa Indonesia.',
          },
        },
        required: ['transkripsi_berharakat', 'detail_kata', 'ringkasan_saran'],
      };

      const evalAttempts: Array<{ client: GoogleGenAI; model: string; useThinking: boolean; timeoutMs: number; label: string }> = [
        { client: aiV1, model: 'gemini-3.1-flash-lite', useThinking: false, timeoutMs: 14000, label: 'v1:flash-lite' },
        { client: aiBeta, model: 'gemini-3.1-flash-lite', useThinking: false, timeoutMs: 12000, label: 'v1beta:flash-lite' },
        { client: aiV1, model: 'gemini-4-hydrogen', useThinking: true, timeoutMs: 12000, label: 'v1:hydrogen' },
      ];

      for (const attempt of evalAttempts) {
        if (isModelInCooldown(attempt.model)) {
          traceLog.push(`${attempt.label}:cooldown`);
          continue;
        }
        const tEval = Date.now();
        try {
          const response = await withTimeout(
            attempt.client.models.generateContent({
              model: attempt.model,
              contents: {
                parts: [audioInlinePart, { text: prompt }],
              },
              config: {
                ...(attempt.useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
                responseMimeType: 'application/json',
                responseSchema,
              },
            }),
            attempt.timeoutMs,
            attempt.label
          );

          const rawText = (response.text ?? '{}').trim();
          const parsed = JSON.parse(rawText);
          if (Array.isArray(parsed?.detail_kata) && parsed.detail_kata.length > 0) {
            traceLog.push(`${attempt.label}:ok(${Date.now() - tEval}ms)`);
            res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
            res.status(200).json({
              ...parsed,
              sttAnchorText: effectiveSpokenAnchor,
              modeInfo,
            });
            return;
          }
          traceLog.push(`${attempt.label}:empty(${Date.now() - tEval}ms)`);
        } catch (evalErr: any) {
          const msg = evalErr?.message || String(evalErr);
          const isQuota = markModelCooldownIfQuota(attempt.model, msg);
          traceLog.push(`${attempt.label}:${isQuota ? '429' : 'err'}(${Date.now() - tEval}ms)`);
          if (!isQuota) {
            console.warn(`[Tilawah Eval Attempt Warning (${attempt.label})]:`, msg);
          }
        }
      }

      // Graceful guaranteed fallback: we already have verified Arabic STT transcript from Stage 1
      traceLog.push('fallback:stt-alignment');
      res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
      res.status(200).json({
        transcribedText: effectiveSpokenAnchor,
        useLocalAlignmentWithTranscript: true,
        modeInfo,
      });
    } catch (err: any) {
      console.error('[Tilawah Audio Evaluation Outer Error]:', err?.message || err);
      res.status(500).json({
        error: err?.message || 'Gagal menganalisis audio tilawah.',
        fallbackToLocal: true,
      });
    }
  });

  const distIndexHtml = path.join(DIST_DIR, 'index.html');
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction && fs.existsSync(distIndexHtml)) {
    app.use(express.static(DIST_DIR));
    app.get(/.*/, (_req, res) => {
      if (fs.existsSync(distIndexHtml)) {
        res.sendFile(distIndexHtml);
      } else {
        res.status(503).type('text/plain').send('Application is rebuilding, please refresh shortly.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`[Server] JejakTaqwa running on http://${HOST}:${PORT}`);
  });
}

startServer();
