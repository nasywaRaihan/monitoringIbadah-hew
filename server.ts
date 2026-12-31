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

      // For long surah ranges (>120 words), use fast STT transcription + deterministic sequential word-by-word evaluation
      if (!isIqroMode && targetWords.length > 120) {
        let sttText = '';
        let sttSucceeded = false;
        let sttErrMsg = '';
        let sttHitQuota = false;
        let sttSwitchedDueToDailyLimit = false;
        const cleanBrowserTranscript = String(browserTranscript || '').trim();

        const sttPromptLong =
          'Transkripsikan kata-kata bahasa Arab yang benar-benar diucapkan dalam audio ini lengkap dengan harakatnya apa adanya tanpa auto-correct. Jika audio hanya hening atau noise, kembalikan string kosong "". Keluarkan hanya teks Arab.';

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
            timeoutMs: 11000,
            promptText: sttPromptLong,
          },
          {
            key: 'stt-lite',
            client: aiV1,
            model: 'gemini-3.1-flash-lite',
            useThinking: false,
            timeoutMs: 13000,
            promptText: sttPromptLong,
          },
          {
            key: 'stt-hydrogen',
            client: aiV1,
            model: 'gemini-4-hydrogen',
            useThinking: true,
            timeoutMs: 14000,
            promptText: sttPromptLong,
          },
        ];

        const sttAttempts = isHxPriority
          ? allSttAttempts
          : allSttAttempts.filter((a) => a.model !== 'gemini-3.5-transcribe');

        for (const attempt of sttAttempts) {
          if (isModelInCooldown(attempt.model)) {
            if (attempt.model === 'gemini-3.5-transcribe') sttSwitchedDueToDailyLimit = true;
            traceLog.push(`${attempt.key}:cooldown`);
            continue;
          }
          const tAttempt = Date.now();
          try {
            const sttResp = await withTimeout(
              attempt.client.models.generateContent({
                model: attempt.model,
                contents: { parts: [audioInlinePart, { text: attempt.promptText }] },
                ...(attempt.useThinking
                  ? { config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } }
                  : { config: { temperature: 0 } }),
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
              if (attempt.model === 'gemini-3.5-transcribe') sttSwitchedDueToDailyLimit = true;
            }
            sttErrMsg = msg;
            traceLog.push(`${attempt.key}:${isQuota ? '429' : 'err'}(${Date.now() - tAttempt}ms)`);
          }
        }

        const modeInfo = sttSwitchedDueToDailyLimit
          ? {
              engineTier: 'backup' as const,
              usedFallbackModel: true,
              fallbackReason: 'daily_quota_switched' as const,
              userNotice:
                'Batas pemakaian mesin pengenal suara utama hari ini (25 kali) sudah tercapai, sehingga bacaan ini otomatis diperiksa menggunakan mesin cadangan.',
            }
          : {
              engineTier: isHxPriority ? ('primary' as const) : ('standard' as const),
              usedFallbackModel: false,
              userNotice: '',
            };

        if (!sttSucceeded && !cleanBrowserTranscript) {
          res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
          res.status(sttHitQuota ? 429 : 500).json({
            error: sttHitQuota
              ? 'Batas pemakaian pemeriksaan suara otomatis untuk hari ini sudah penuh. Rekaman Anda aman—silakan coba beberapa saat lagi.'
              : sttErrMsg || 'Gagal memproses rekaman audio di server.',
            fallbackToLocal: true,
            ...(sttHitQuota ? { isQuotaExhausted: true } : {}),
          });
          return;
        }

        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: sttText || cleanBrowserTranscript,
          useLocalAlignmentWithTranscript: true,
          modeInfo,
        });
        return;
      }

      // =========================================================================
      // PASS 1: TRUE BLIND ACOUSTIC PHONETIC LISTENER (NO ARABIC SCRIPT!)
      // CRITICAL: Zero target text, zero Quran/Iqro framing, zero Arabic output!
      // Asking the model to emit Arabic script in Pass 1 re-activates its
      // memorized Quran prior and auto-corrects "bas-mal" -> "بِسْمِ".
      // Pure non-lexical Latin/IPA vowel audit eliminates that bias completely.
      // =========================================================================
      const blindPrompt = `You are an acoustic phonetician performing a STRICT NON-LEXICAL vowel audit on an audio recording.
CRITICAL RULES:
1. DO NOT recognize, identify, normalize, or auto-correct this speech to ANY known language word, prayer, song, or memorized phrase. Treat EVERY sound strictly as unknown nonsense syllables.
2. Output ONLY pure Latin phonetic symbols using these EXACT vowel letters (NO English spelling like "ee", "oo", "ay", "uh"):
   - "a" = open vowel like "a" in "father" (short) or "aa" (long ~2 beats)
   - "i" = close front vowel like "i" in "machine" (short) or "ii" (long ~2 beats)
   - "u" = close back vowel like "u" in "flute" (short) or "uu" (long ~2 beats)
   - "an", "in", "un" = vowel followed by nasal /n/ at the end of a syllable
   - Double consonant (e.g. "bb", "mm", "nn", "rr", "ll") when audibly held longer.
   - Closed syllable with no trailing vowel when consonant ends cleanly (e.g. "dak", "dik", "duk", "tak", "tik").
3. Do NOT output any Arabic script anywhere.
4. Before writing the full stream, carefully inspect the VERY FIRST 3 syllables physically heard in the waveform and record their exact pure vowel ("a", "i", or "u") in "first_three_vowels".
5. Record every spoken syllable sequentially in "raw_phonetic_stream" using hyphenated lowercase Latin syllables separated by spaces for pauses/breath breaks.
6. Also output "vowel_sequence": an ordered list of the exact pure vowel sound ("a", "i", "u", "aa", "ii", "uu", "an", "in", "un") heard in every syllable from start to finish.
7. If the audio is completely silent or pure background noise with no clear human speech, set "is_silence": true and leave strings empty / arrays empty.`;

      const blindSchema = {
        type: Type.OBJECT,
        properties: {
          is_silence: { type: Type.BOOLEAN },
          first_three_vowels: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exact pure vowels (a, i, u, aa, ii, uu) heard in the first 1-3 spoken syllables.',
          },
          raw_phonetic_stream: {
            type: Type.STRING,
            description:
              'Exact hyphenated lowercase Latin syllables physically heard (pure a/i/u vowels, NO Arabic script, NO auto-correction).',
          },
          vowel_sequence: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Ordered list of pure vowels heard in each syllable from start to end.',
          },
        },
        required: ['is_silence', 'first_three_vowels', 'raw_phonetic_stream', 'vowel_sequence'],
      };

      const blindAttempts: Array<{
        client: GoogleGenAI;
        model: string;
        useThinking: boolean;
        thinkingLevel?: ThinkingLevel;
        timeoutMs: number;
        label: string;
      }> = isHxPriority
        ? [
            {
              client: aiV1,
              model: 'gemini-4-hydrogen',
              useThinking: true,
              thinkingLevel: ThinkingLevel.MEDIUM,
              timeoutMs: 18000,
              label: 'blind:hydrogen-med',
            },
            {
              client: aiV1,
              model: 'gemini-4-hydrogen',
              useThinking: true,
              thinkingLevel: ThinkingLevel.LOW,
              timeoutMs: 14000,
              label: 'blind:hydrogen-low',
            },
            {
              client: aiV1,
              model: 'gemini-3.5-flash-lite',
              useThinking: false,
              timeoutMs: 12000,
              label: 'blind:3.5-lite',
            },
          ]
        : [
            {
              client: aiV1,
              model: 'gemini-4-hydrogen',
              useThinking: true,
              thinkingLevel: ThinkingLevel.LOW,
              timeoutMs: 14000,
              label: 'blind:hydrogen-low',
            },
            {
              client: aiV1,
              model: 'gemini-3.5-flash-lite',
              useThinking: false,
              timeoutMs: 12000,
              label: 'blind:3.5-lite',
            },
            {
              client: aiV1,
              model: 'gemini-3.1-flash-lite',
              useThinking: false,
              timeoutMs: 12000,
              label: 'blind:3.1-lite',
            },
          ];

      let blindResult: {
        is_silence: boolean;
        first_three_vowels: string[];
        raw_phonetic_stream: string;
        vowel_sequence: string[];
      } | null = null;
      let blindErrMsg = '';
      let blindHitQuota = false;

      for (const attempt of blindAttempts) {
        if (isModelInCooldown(attempt.model)) {
          traceLog.push(`${attempt.label}:cooldown`);
          continue;
        }
        const tBlind = Date.now();
        try {
          const resp = await withTimeout(
            attempt.client.models.generateContent({
              model: attempt.model,
              contents: { parts: [audioInlinePart, { text: blindPrompt }] },
              config: {
                ...(attempt.useThinking
                  ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel || ThinkingLevel.LOW } }
                  : { temperature: 0 }),
                responseMimeType: 'application/json',
                responseSchema: blindSchema,
              },
            }),
            attempt.timeoutMs,
            attempt.label
          );
          const parsed = JSON.parse((resp.text ?? '{}').trim());
          if (typeof parsed?.is_silence === 'boolean') {
            blindResult = {
              is_silence: Boolean(parsed.is_silence),
              first_three_vowels: Array.isArray(parsed.first_three_vowels)
                ? parsed.first_three_vowels.map((v: any) => String(v || '').trim())
                : [],
              raw_phonetic_stream: String(parsed.raw_phonetic_stream || '').trim(),
              vowel_sequence: Array.isArray(parsed.vowel_sequence)
                ? parsed.vowel_sequence.map((v: any) => String(v || '').trim())
                : [],
            };
            traceLog.push(
              `${attempt.label}:ok(${Date.now() - tBlind}ms,len=${blindResult.raw_phonetic_stream.length})`
            );
            break;
          }
          traceLog.push(`${attempt.label}:empty(${Date.now() - tBlind}ms)`);
        } catch (err: any) {
          const msg = err?.message || String(err);
          const isQuota = markModelCooldownIfQuota(attempt.model, msg);
          if (isQuota) blindHitQuota = true;
          blindErrMsg = msg;
          traceLog.push(`${attempt.label}:${isQuota ? '429' : 'err'}(${Date.now() - tBlind}ms)`);
          if (!isQuota) {
            console.warn(`[Tilawah ${attempt.label} Warning]:`, msg);
          }
        }
      }

      const modeInfo = {
        engineTier: isHxPriority ? ('primary' as const) : ('standard' as const),
        usedFallbackModel: false,
        userNotice: '',
      };

      const cleanBrowserTranscript = String(browserTranscript || '').trim();

      if (blindResult && blindResult.is_silence && !blindResult.raw_phonetic_stream && !cleanBrowserTranscript) {
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(200).json({
          transcribedText: '',
          useLocalAlignmentWithTranscript: true,
          modeInfo,
        });
        return;
      }

      // If Pass 1 failed completely, fall back gracefully to browser transcript
      if (!blindResult || !blindResult.raw_phonetic_stream) {
        if (cleanBrowserTranscript) {
          traceLog.push('fallback:browser-transcript');
          res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
          res.status(200).json({
            transcribedText: cleanBrowserTranscript,
            useLocalAlignmentWithTranscript: true,
            modeInfo,
          });
          return;
        }
        res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
        res.status(blindHitQuota ? 429 : 500).json({
          error: blindHitQuota
            ? 'Batas pemakaian pemeriksaan suara otomatis untuk hari ini sudah penuh. Rekaman Anda aman—silakan coba beberapa saat lagi.'
            : blindErrMsg || 'Gagal memproses rekaman audio di server.',
          fallbackToLocal: true,
          ...(blindHitQuota ? { isQuotaExhausted: true } : {}),
        });
        return;
      }

      // Normalize any accidental English vowel spelling ("ee" -> "ii", "oo" -> "uu") in raw phonetic stream
      const normalizedPhoneticStream = blindResult.raw_phonetic_stream
        .replace(/ee/gi, 'ii')
        .replace(/oo/gi, 'uu');
      const normalizedFirstThree = blindResult.first_three_vowels.join(', ');
      const normalizedVowelSeq = blindResult.vowel_sequence.join(', ');

      // =========================================================================
      // PASS 2: STRICT TEXT-ONLY PHONETIC COMPARATOR
      // Compares target words strictly against Pass 1's pure Latin blind audio.
      // Never auto-corrects Pass 1's vowels; properly allows Arabic washal/Alif-Lam!
      // =========================================================================
      const targetIndexedList = targetWords
        .map((w: string, i: number) => `${i + 1}. "${w}"`)
        .join('\n');

      const comparatorPrompt = `Anda adalah auditor ketat perbandingan fonetik bacaan ${isIqroMode ? 'Iqro' : "Al-Qur'an"}.
Anda diberi BUKTI AKUSTIK BUTA (hasil pendengaran murni tanpa konteks teks target) dari rekaman audio pengguna.

BUKTI AKUSTIK BUTA (SUMBER KEBENARAN MUTLAK — DILARANG DIUBAH / DILARANG AUTO-CORRECT):
- Vokal 3 Suku Kata Pertama: [${normalizedFirstThree}]
- Transkripsi Suku Kata Latin Mentah: "${normalizedPhoneticStream}"
- Urutan Vokal Lengkap: [${normalizedVowelSeq}]

DAFTAR TARGET ${isIqroMode ? 'IQRO' : 'AYAT'} (${surahName}, tepat ${targetWords.length} butir):
${targetIndexedList}

ATURAN AUDIT KETAT (WAJIB DIPATUHI):
1. Bandingkan setiap butir target (1 s.d. ${targetWords.length}) secara berurutan terhadap BUKTI AKUSTIK BUTA di atas.
   - Salin vokal dari BUKTI AKUSTIK BUTA apa adanya: JANGAN memperbaiki vokal yang salah, dan JANGAN pula mengarang kesalahan jika vokal pada BUKTI AKUSTIK BUTA sudah cocok dengan target!
2. Pada bacaan sambung Arab (washal), pecah suku kata sesuai batas kata TANPA mengubah vokalnya sedikit pun!
   - Contoh SALAH harakat: jika bukti akustik berbunyi "bas-mal-laa-hir" atau "bas-ma-laa-hi" (vokal awal = [a, a]) sedangkan target #1 adalah "بِسْمِ" (bis-mi, vokal [i, i]), maka WAJIB:
     - "bunyi_target_latin": "bis-mi"
     - "bunyi_terdengar_latin": "bas-ma" (atau "bas-mal") — DILARANG mengubah "a" menjadi "i"!
     - "kata_terbaca": "بَسْمَ" (atau "بَسْمَلْ")
     - "status": "salah"
     - "catatan_kesalahan": "Salah harakat pada huruf ب (dan م): seharusnya Kasrah (i, 'bis-mi'), tetapi terdengar Fathah (a, 'bas-ma')."
3. Jika sebuah butir target TIDAK muncul dalam BUKTI AKUSTIK BUTA (dilewati di tengah atau akhir), WAJIB isi "bunyi_terdengar_latin": "-", "kata_terbaca": "-", dan "status": "terlewat"!
4. ATURAN KETAT HARAKAT (YANG WAJIB "salah"):
   - Fathah (a) ≠ Kasrah (i) ≠ Dhammah (u). Jika berbeda 1 vokal saja (misal "bis-mi" vs "bas-mi"/"bas-ma"/"bus-mu", "ka-ta-ba" vs "ka-ta-bu", "a-ba-ta" vs "a-bi-ta"), WAJIB "status": "salah"!
   - Tanwin (an/in/un) ≠ vokal biasa (a/i/u). Jika berbeda, WAJIB "status": "salah"!
   - Harakat hidup ≠ Sukun (kecuali ${isIqroMode && !iqroAllowsEndWaqaf ? 'TIDAK ADA pengecualian waqaf di latihan Iqro ini; semua butir wajib berharakat penuh!' : 'waqaf di akhir ayat, misal r-ra-hiim / ra-hii-m untuk الرَّحِيمِ atau Mad Iwadh an->aa'}).
   - Perbedaan panjang-pendek (aa/ii/uu vs a/i/u) pada Iqro -> WAJIB "status": "salah"!
   - Perbedaan konsonan jelas (s/sh/ts, h/kh, d/dh, t/th, z/dz/zh, q/k, '/a) -> WAJIB "status": "salah"!
5. ATURAN WAJIB WASHAL & ALIF LAM (JANGAN SALAHKAN BACAAN YANG BENAR!):
   - Dalam bacaan Al-Qur'an bersambung (washal), Hamzatul Washl (ٱ) dan Lam Syamsiyah bersifat lebur/menyatu dengan kata sebelumnya!
   - Oleh karena itu, transkripsi seperti "laa-hi", "la-hi", atau "l-laa-hi" setelah "bis-mi"/"bis-mil" untuk "ٱللَّهِ" adalah **BENAR** (bukan "terlewat alif awal"!).
   - Transkripsi seperti "rah-maa-ni", "rah-ma-ni", atau "r-rah-maa-ni" setelah kata sebelumnya untuk "ٱلرَّحْمَٰنِ" adalah **BENAR** (bukan "terlewat alif-lam syamsiyah"!).
   - Transkripsi seperti "ra-hiim", "ra-hii-mi", atau "r-ra-hiim" di akhir ayat untuk "ٱلرَّحِيمِ" adalah **BENAR**!
   - Konsonan ganda ("ll", "rr") yang ditulis satu huruf ("l", "r") oleh transkripsi fonetik kasar di awal kata washal tetap dianggap **BENAR** asalkan vokalnya cocok.
   - Ejaan Latin "o"/"e" karena tafkhim Indonesia pada huruf isti'la (ص ض ط ظ ق غ خ ر) masih dianggap sama dengan Fathah ("a").
   - Untuk butir yang "benar": WAJIB tulis "kata_terbaca" menggunakan ejaan Arab penuh dari "kata_target" TANPA menempelkan konsonan sambung kata berikutnya (jangan tulis "بِسْمِلْ" untuk "بِسْمِ", jangan tulis "لَاهِرْ" untuk "ٱللَّهِ", jangan tulis "رَحْمَٰنِرْ" untuk "ٱلرَّحْمَٰنِ", dan jangan menghilangkan awalan "ٱل" pada "ٱللَّهِ"/"ٱلرَّحْمَٰنِ"/"ٱلرَّحِيمِ"!). Khusus kata terakhir ayat yang dibaca waqaf sukun, boleh ditulis dengan sukun (misal "ٱلرَّحِيمْ").
   - Untuk butir yang "salah": WAJIB tulis "kata_terbaca" dengan batas huruf kata tersebut saja (tanpa menempelkan konsonan kata berikutnya) lengkap dengan harakat Arab yang PERSIS mencerminkan vokal salah di "bunyi_terdengar_latin" (contoh: "بَسْمَ" untuk "بِسْمِ" yang terdengar "bas-ma").
   - Untuk "bunyi_target_latin" dan "bunyi_terdengar_latin", jangan ikutkan konsonan washal kata berikutnya (contoh: untuk #1 tulis "bis-mi" vs "bas-ma", bukan "bis-mil" vs "bas-mal").
6. Juga isi "transkripsi_berharakat" dengan kalimat Arab berharakat lengkap yang PERSIS mencerminkan bukti akustik buta (contoh jika bukti berkata "bas-mal-laa-hir", tulis "بَسْمَلْ لَاهِ الرَّحْمَٰنِ الرَّحِيمْ", bukan "بِسْمِ").
7. "detail_kata" WAJIB berisi tepat ${targetWords.length} item berurutan. Berikan "catatan_kesalahan" dalam bahasa Indonesia yang santun dan jelas (kosongkan "" jika "benar").`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          transkripsi_berharakat: {
            type: Type.STRING,
            description:
              'Kalimat Arab lengkap berharakat yang mencerminkan bukti akustik buta secara jujur tanpa auto-correct.',
          },
          detail_kata: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                kata_target: { type: Type.STRING },
                bunyi_target_latin: { type: Type.STRING },
                bunyi_terdengar_latin: { type: Type.STRING },
                kata_terbaca: { type: Type.STRING },
                status: { type: Type.STRING },
                catatan_kesalahan: { type: Type.STRING },
              },
              required: [
                'kata_target',
                'bunyi_target_latin',
                'bunyi_terdengar_latin',
                'kata_terbaca',
                'status',
                'catatan_kesalahan',
              ],
            },
          },
          ringkasan_saran: {
            type: Type.STRING,
            description: 'Saran perbaikan singkat dan santun dalam bahasa Indonesia.',
          },
        },
        required: ['transkripsi_berharakat', 'detail_kata', 'ringkasan_saran'],
      };

      const evalAttempts: Array<{
        client: GoogleGenAI;
        model: string;
        useThinking: boolean;
        thinkingLevel?: ThinkingLevel;
        timeoutMs: number;
        label: string;
      }> = [
        {
          client: aiV1,
          model: 'gemini-3.5-flash-lite',
          useThinking: false,
          timeoutMs: 12000,
          label: 'cmp:3.5-lite',
        },
        {
          client: aiV1,
          model: 'gemini-4-hydrogen',
          useThinking: true,
          thinkingLevel: ThinkingLevel.LOW,
          timeoutMs: 14000,
          label: 'cmp:hydrogen-low',
        },
        {
          client: aiV1,
          model: 'gemini-3.1-flash-lite',
          useThinking: false,
          timeoutMs: 12000,
          label: 'cmp:3.1-lite',
        },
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
              contents: comparatorPrompt,
              config: {
                ...(attempt.useThinking
                  ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel || ThinkingLevel.LOW } }
                  : { temperature: 0 }),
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
              blindPhoneticStream: normalizedPhoneticStream,
              firstThreeVowels: blindResult.first_three_vowels,
              sttAnchorText: parsed.transkripsi_berharakat || normalizedPhoneticStream,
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

      // Guaranteed fallback: return blind phonetic stream
      traceLog.push('fallback:blind-stream-alignment');
      res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
      res.status(200).json({
        transcribedText: normalizedPhoneticStream,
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
