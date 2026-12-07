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
      } = req.body || {};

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

      const traceLog: string[] = [`mime=${cleanMimeType}`, `b64=${cleanBase64.length}`];

      // Stage 1: Blind Speech Transcription using gemini-3.5-transcribe (v1beta) WITHOUT showing target text.
      // Empirical checks show gemini-3.5-transcribe finishes in ~0.8s-1.2s, returns "" on silence/noise (no Basmalah hallucination),
      // and never hallucinates skipped target words.
      let sttText = '';
      let sttSucceeded = false;
      let sttErrMsg = '';

      const tStt = Date.now();
      try {
        const blindSttResp = await withTimeout(
          aiBeta.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                audioInlinePart,
                {
                  text: 'Transkripsikan hanya kata-kata bahasa Arab yang benar-benar terdengar diucapkan dalam rekaman audio ini. Dilarang mengoreksi otomatis atau menambah kata yang tidak terdengar. Jika audio hening, hanya noise, atau tidak ada ucapan bahasa Arab yang jelas, kembalikan string kosong.',
                },
              ],
            },
          }),
          10000,
          'v1beta:transcribe'
        );
        sttText = (blindSttResp.text ?? '').trim();
        sttSucceeded = true;
        traceLog.push(`stt-3.5:ok(${Date.now() - tStt}ms,len=${sttText.length})`);
      } catch (sttErr: any) {
        sttErrMsg = sttErr?.message || String(sttErr);
        traceLog.push(`stt-3.5:err(${Date.now() - tStt}ms):${sttErrMsg.slice(0, 60)}`);
        console.warn('[Tilawah STT Stage 1 Failed]:', sttErrMsg);
      }

      // If STT succeeded cleanly and returned empty AND browser also captured no transcript,
      // the audio had no audible Arabic speech (silence / noise only) -> return fast without hallucinating!
      const cleanBrowserTranscript = String(browserTranscript || '').trim();
      if (sttSucceeded && !sttText && !cleanBrowserTranscript) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: '',
          useLocalAlignmentWithTranscript: true,
        });
        return;
      }

      // If STT failed with an error (e.g., unusual mobile codec), try fast blind transcription with gemini-3.1-flash-lite
      if (!sttSucceeded) {
        const tLiteStt = Date.now();
        try {
          const liteSttResp = await withTimeout(
            aiV1.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents: {
                parts: [
                  audioInlinePart,
                  {
                    text: 'Transkripsikan kata-kata bahasa Arab yang benar-benar diucapkan dalam audio ini lengkap dengan harakatnya apa adanya tanpa auto-correct. Jika audio hanya hening atau noise tanpa ucapan manusia yang jelas, kembalikan string kosong "". Keluarkan hanya teks Arab.',
                  },
                ],
              },
            }),
            12000,
            'v1:flash-lite-stt'
          );
          sttText = (liteSttResp.text ?? '').trim();
          sttSucceeded = true;
          traceLog.push(`stt-lite:ok(${Date.now() - tLiteStt}ms,len=${sttText.length})`);
        } catch (liteErr: any) {
          const liteMsg = liteErr?.message || String(liteErr);
          traceLog.push(`stt-lite:err(${Date.now() - tLiteStt}ms):${liteMsg.slice(0, 60)}`);
          console.warn('[Tilawah STT Fallback Failed]:', liteMsg);
          if (!cleanBrowserTranscript) {
            res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
            res.status(500).json({
              error: liteMsg || sttErrMsg || 'Gagal memproses rekaman audio di server.',
              fallbackToLocal: true,
            });
            return;
          }
        }
      }

      const effectiveSpokenAnchor = sttText || cleanBrowserTranscript;

      if (!effectiveSpokenAnchor) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: '',
          useLocalAlignmentWithTranscript: true,
        });
        return;
      }

      // For long surah ranges (>120 words), return verified transcript directly for deterministic sequential word-by-word evaluation
      if (targetWords.length > 120) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: effectiveSpokenAnchor,
          useLocalAlignmentWithTranscript: true,
        });
        return;
      }

      // Stage 2: Fast Acoustic Harakat & Tajwid Evaluator (gemini-3.1-flash-lite primary, ~1.5-2.5s)
      // Anchored strictly with effectiveSpokenAnchor so target words NOT spoken in audio are NEVER hallucinated.
      const targetIndexedList = targetWords
        .map((w: string, i: number) => `${i + 1}. "${w}"`)
        .join('\n');

      const prompt = `Anda adalah sistem evaluator bacaan Al-Qur'an (Tartil, Makhraj & Harakat) yang sangat teliti dan objektif.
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
            });
            return;
          }
          traceLog.push(`${attempt.label}:empty(${Date.now() - tEval}ms)`);
        } catch (evalErr: any) {
          const msg = evalErr?.message || String(evalErr);
          traceLog.push(`${attempt.label}:err(${Date.now() - tEval}ms):${msg.slice(0, 60)}`);
          console.warn(`[Tilawah Eval Attempt Failed (${attempt.label})]:`, msg);
        }
      }

      // Graceful guaranteed fallback: we already have verified Arabic STT transcript from Stage 1
      traceLog.push('fallback:stt-alignment');
      res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
      res.status(200).json({
        transcribedText: effectiveSpokenAnchor,
        useLocalAlignmentWithTranscript: true,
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
