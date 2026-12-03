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

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

      const ai = getAiClient();
      if (!ai) {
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

      // Strip data URL prefix if present (e.g. "data:audio/webm;base64,...")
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

      // Helper for pre-recorded Arabic recitation transcription using gemini-3.5-transcribe
      const transcribeWithGeminiAudio = async (): Promise<string> => {
        const transcribeResp = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: cleanMimeType,
                  data: cleanBase64,
                },
              },
              {
                text: `Transkripsikan bacaan Al-Qur'an bahasa Arab pada audio ini kata demi kata persis seperti yang diucapkan pengguna (jangan mengoreksi otomatis kata yang salah ucap atau terlewat). Referensi surah: ${surahName}. Keluarkan hanya teks Arab hasil transkripsi.`,
              },
            ],
          },
        });
        return (transcribeResp.text ?? '').trim();
      };

      // For long surah ranges (>120 words, e.g. Al-Baqarah full or 15+ ayahs), transcribe via gemini-3.5-transcribe
      // and let deterministic sequential word-by-word evaluator align all target words without hitting JSON output limits.
      if (targetWords.length > 120) {
        const transcribedText = await transcribeWithGeminiAudio();
        res.status(200).json({
          transcribedText,
          useLocalAlignmentWithTranscript: true,
        });
        return;
      }

      const targetIndexedList = targetWords
        .map((w: string, i: number) => `${i + 1}. "${w}"`)
        .join('\n');

      const prompt = `Anda adalah sistem evaluator bacaan Al-Qur'an (Tartil, Makhraj & Harakat) yang sangat teliti dan objektif.
Dengarkan rekaman suara pengguna ini dengan seksama kata demi kata, huruf demi huruf, dan HARAKAT DEMI HARAKAT (Fathah َ, Kasrah ِ, Dhammah ُ, Fathatain ً, Kasratain ٍ, Dhammatain ٌ, Sukun ْ, dan Tasydid/Syaddah ّ).

Target Bacaan (${surahName}):
${targetIndexedList}

Catatan Transkripsi Kasar Browser (hanya referensi tambahan, JANGAN dipercaya untuk harakat karena browser sering mengabaikan kesalahan harakat):
"${browserTranscript}"

INSTRUKSI WAJIB & KETAT MENGENAI HARAKAT & HURUF:
1. Tulis apa yang BENAR-BENAR DIUCAPKAN pengguna lengkap dengan harakatnya (tashkeel penuh: َ ِ ُ ً ٍ ٌ ْ ّ) berdasarkan SUARA AUDIO, BUKAN menyalin harakat dari teks ayat target!
2. JANGAN PERNAH mengoreksi otomatis (auto-correct) harakat yang salah ucap!
   - Contoh: Jika kata target adalah "بِرَبِّ" (bi-rab-bi) tetapi pengguna membaca "بَرَبَّ" (ba-rab-ba) atau "بِرَبَّ" (bi-rab-ba) atau "بِرَبُّ" (bi-rab-bu), Anda WAJIB menuliskan "kata_terbaca" sesuai bunyi yang salah tersebut (misal "بِرَبَّ"), memberi status "salah", dan menjelaskan kesalahan harakatnya secara spesifik (misal: "Salah harakat pada huruf Ba kedua: seharusnya kasrah (بِّ / bi), tetapi terdengar fathah (بَّ / ba)").
   - Contoh: Jika kata target adalah "مَلِكِ" (ma-li-ki) tetapi pengguna membaca "مَلِكَ" (ma-li-ka) atau "مَلَكِ" (ma-la-ki), tulis "kata_terbaca" sesuai yang terdengar, beri status "salah", dan jelaskan huruf mana yang salah harakatnya.
   - Contoh: Jika kata target di tengah kalimat seharusnya dibaca hidup (wasal) atau memiliki harakat tertentu namun pengguna mengubah harakatnya (fathah/kasrah/dhammah/tanwin/tasydid tertukar), WAJIB dinilai "salah".
   - Catatan Waqaf: Jika kata berada di AKHIR AYAT dan pengguna berhenti (waqaf) dengan mensukunkan huruf terakhir sesuai kaidah waqaf bahasa Arab (misal النَّاسِ dibaca النَّاسْ saat waqaf), itu BENAR sesuai kaidah waqaf. Namun jika di tengah ayat pengguna salah harakat (atau di akhir ayat pengguna tidak waqaf melainkan mengganti harakat akhir menjadi harakat lain yang salah, misal kasrah menjadi fathah/dhammah), maka WAJIB dinilai "salah"!
3. Jika ada kata target yang tidak diucapkan / terlewat di dalam audio, isi "kata_terbaca" dengan "-" dan "status" dengan "terlewat".
4. Jumlah item pada array "detail_kata" HARUS SAMA PERSIS dengan jumlah kata target (${targetWords.length} kata) sesuai urutan.`;

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: cleanMimeType,
                  data: cleanBase64,
                },
              },
              {
                text: prompt,
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                transkripsi_berharakat: {
                  type: Type.STRING,
                  description:
                    'Transkripsi bahasa Arab lengkap dengan harakat (tashkeel penuh) persis seperti yang diucapkan pengguna di dalam audio tanpa auto-correct.',
                },
                detail_kata: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kata_target: {
                        type: Type.STRING,
                        description: 'Kata dari ayat asli.',
                      },
                      kata_terbaca: {
                        type: Type.STRING,
                        description:
                          'Kata lengkap dengan harakat persis seperti yang diucapkan pengguna di audio (isi "-" jika terlewat).',
                      },
                      status: {
                        type: Type.STRING,
                        description: 'Harus bernilai "benar", "salah", atau "terlewat".',
                      },
                      catatan_kesalahan: {
                        type: Type.STRING,
                        description:
                          'Penjelasan spesifik dalam bahasa Indonesia yang santun jika salah harakat, salah tasydid, salah panjang pendek mad, tertukar makhraj huruf, atau terlewat. Kosongkan jika benar.',
                      },
                    },
                    required: ['kata_target', 'kata_terbaca', 'status', 'catatan_kesalahan'],
                  },
                },
                ringkasan_saran: {
                  type: Type.STRING,
                  description:
                    'Saran perbaikan singkat dan spesifik mengenai ketepatan harakat, makhraj, atau kelancaran ayat ini.',
                },
              },
              required: ['transkripsi_berharakat', 'detail_kata', 'ringkasan_saran'],
            },
          },
        });

        const rawText = (response.text ?? '{}').trim();
        const parsed = JSON.parse(rawText);
        if (Array.isArray(parsed?.detail_kata) && parsed.detail_kata.length > 0) {
          res.status(200).json(parsed);
          return;
        }
      } catch (primaryErr: any) {
        console.warn('[Tilawah Primary Acoustic Eval Fallback to Transcribe]:', primaryErr?.message || primaryErr);
      }

      // Secondary server fallback: transcribe Arabic speech with gemini-3.5-transcribe
      const transcribedText = await transcribeWithGeminiAudio();
      res.status(200).json({
        transcribedText,
        useLocalAlignmentWithTranscript: true,
      });
    } catch (err: any) {
      console.error('[Tilawah Audio Evaluation Error]:', err?.message || err);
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
