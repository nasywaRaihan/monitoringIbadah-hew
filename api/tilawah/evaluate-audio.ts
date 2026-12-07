import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

function getAiClient(apiVersion?: string): GoogleGenAI | null {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const apiKey = proc?.env?.GEMINI_API_KEY;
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

interface ServerlessReq {
  method?: string;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  end: (chunk?: string) => void;
}

async function readParsedJsonBody(req: ServerlessReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (typeof req[Symbol.asyncIterator] === 'function') {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) {
        return JSON.parse(raw);
      }
    } catch {
      return {};
    }
  }
  return {};
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method === 'GET') {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const hasKey = Boolean(proc?.env?.GEMINI_API_KEY);
    res.status(200).json({ ok: true, endpoint: 'tilawah-evaluate-audio', hasKey });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Gunakan POST.' });
    return;
  }

  try {
    const parsedBody = await readParsedJsonBody(req);

    const {
      audioBase64,
      mimeType = 'audio/webm',
      surahName = '',
      targetWords = [],
      browserTranscript = '',
    } = parsedBody;

    const aiBeta = getAiClient('v1beta');
    const aiV1 = getAiClient();
    if (!aiBeta || !aiV1) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum tersedia di server (Vercel Environment Variables). Tambahkan GEMINI_API_KEY pada pengaturan project lalu Redeploy.',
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

    // Stage 1: Blind Speech Transcription using gemini-3.5-transcribe (v1beta)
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
        7000,
        'v1beta:transcribe'
      );
      sttText = (blindSttResp.text ?? '').trim();
      sttSucceeded = true;
      traceLog.push(`stt-3.5:ok(${Date.now() - tStt}ms,len=${sttText.length})`);
    } catch (sttErr: any) {
      sttErrMsg = sttErr?.message || String(sttErr);
      traceLog.push(`stt-3.5:err(${Date.now() - tStt}ms):${sttErrMsg.slice(0, 60)}`);
    }

    const cleanBrowserTranscript = String(browserTranscript || '').trim();
    if (sttSucceeded && !sttText && !cleanBrowserTranscript) {
      res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
      res.status(200).json({
        transcribedText: '',
        useLocalAlignmentWithTranscript: true,
      });
      return;
    }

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

    if (targetWords.length > 120) {
      res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
      res.status(200).json({
        transcribedText: effectiveSpokenAnchor,
        useLocalAlignmentWithTranscript: true,
      });
      return;
    }

    // Stage 2: Anchored Acoustic Harakat & Tajwid Evaluator
    const targetIndexedList = targetWords
      .map((w: unknown, i: number) => `${i + 1}. "${String(w)}"`)
      .join('\n');

    const prompt = `Anda adalah sistem evaluator bacaan Al-Qur'an (Tartil, Makhraj & Harakat) yang sangat teliti dan objektif.
Dengarkan rekaman suara pengguna ini kata demi kata dan harakat demi harakat (Fathah َ, Kasrah ِ, Dhammah ُ, Fathatain ً, Kasratain ٍ, Dhammatain ٌ, Sukun ْ, Tasydid ّ).

Target Bacaan (${String(surahName)}):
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

    const evalAttempts: Array<{
      client: GoogleGenAI;
      model: string;
      useThinking: boolean;
      timeoutMs: number;
      label: string;
    }> = [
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
      }
    }

    traceLog.push('fallback:stt-alignment');
    res.setHeader('X-Tilawah-Trace', traceLog.join(' | '));
    res.status(200).json({
      transcribedText: effectiveSpokenAnchor,
      useLocalAlignmentWithTranscript: true,
    });
  } catch (err: any) {
    res.status(500).json({
      error: err?.message || 'Gagal menganalisis audio tilawah.',
      fallbackToLocal: true,
    });
  }
}
