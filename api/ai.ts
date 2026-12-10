interface ProxyRequest {
  method?: string;
  body?: {
    prompt?: unknown;
    systemInstruction?: unknown;
    jsonMode?: unknown;
  };
}

interface ProxyResponse {
  status: (code: number) => {
    json: (payload: Record<string, unknown>) => unknown;
  };
}

/**
 * Optional Vercel Serverless Proxy for Gemini AI requests.
 * Configure `GEMINI_API_KEY` in Vercel environment variables so shared keys stay
 * strictly server-side and are never exposed in VITE_ client bundles.
 */
export default async function handler(req: ProxyRequest, res: ProxyResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const serverKey = process.env.GEMINI_API_KEY;
  if (!serverKey) {
    return res.status(503).json({
      error: 'Server Gemini proxy key is not configured. Configure your personal Gemini key or set GEMINI_API_KEY server-side.',
    });
  }

  try {
    const { prompt, systemInstruction, jsonMode } = req.body || {};
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Missing prompt string' });
    }

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
    let lastError = 'Gemini upstream failed';

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${serverKey}`;
      const body: Record<string, unknown> = {
        contents: [{ parts: [{ text: prompt.slice(0, 12000) }] }],
        generationConfig: jsonMode
          ? { responseMimeType: 'application/json', temperature: 0.4 }
          : { temperature: 0.7 },
      };
      if (systemInstruction) {
        body.systemInstruction = { parts: [{ text: String(systemInstruction).slice(0, 4000) }] };
      }

      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (upstream.ok) {
        const data = (await upstream.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          return res.status(200).json({ text, model });
        }
      } else {
        const errData = (await upstream.json().catch(() => ({}))) as { error?: { message?: string } };
        lastError = errData?.error?.message || `HTTP ${upstream.status}`;
      }
    }

    return res.status(502).json({ error: lastError });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal AI proxy error';
    return res.status(500).json({ error: message });
  }
}
