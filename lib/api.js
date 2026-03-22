const MODEL = 'gemini-2.0-flash';

const ANALYSIS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    segments: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING' },
          category: { type: 'STRING', enum: ['事実', '気づき', '課題', 'アイデア', '感情', '情報', 'タスク'] },
          note: { type: 'STRING' },
        },
        required: ['text', 'category', 'note'],
      },
    },
    tasks: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING' },
          urgency: { type: 'STRING', enum: ['高', '中', '低'] },
          importance: { type: 'STRING', enum: ['高', '中', '低'] },
          day: { type: 'STRING', enum: ['月', '火', '水', '木', '金', '土', '日', '未定'] },
          minutes: { type: 'INTEGER' },
          reason: { type: 'STRING' },
        },
        required: ['text', 'urgency', 'importance', 'day', 'minutes', 'reason'],
      },
    },
  },
  required: ['segments', 'tasks'],
};

export async function callGemini(apiKey, system, messages, maxTokens = 2048) {
  if (!apiKey) return { error: 'APIキーが未設定です' };
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.5 },
        }),
      }
    );
    if (!res.ok) return { error: 'HTTP ' + res.status };
    const d = await res.json();
    if (d.error) return { error: d.error.message };
    const text = d.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    return text ? { text } : { error: '空レスポンス' };
  } catch (e) {
    return { error: e.message };
  }
}

export async function callGeminiJSON(apiKey, system, messages, maxTokens = 2500) {
  if (!apiKey) return { error: 'APIキーが未設定です' };
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: {
            maxOutputTokens: maxTokens,
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: ANALYSIS_SCHEMA,
          },
        }),
      }
    );
    if (!res.ok) {
      if (res.status === 429) return { error: 'レート制限。1分後に再試行' };
      const body = await res.text().catch(() => '');
      return { error: `HTTP ${res.status}: ${body.slice(0, 100)}` };
    }
    const d = await res.json();
    if (d.error) return { error: d.error.message };
    if (!d.candidates?.length) return { error: d.promptFeedback?.blockReason || '応答なし' };
    const candidate = d.candidates[0];
    if (candidate.finishReason === 'SAFETY') return { error: 'セーフティブロック' };
    const raw = candidate.content?.parts?.filter(p => p.text)?.map(p => p.text)?.join('') || '';
    if (!raw) return { error: '空レスポンス' };
    try {
      const json = JSON.parse(raw);
      if (!Array.isArray(json.segments)) json.segments = [];
      if (!Array.isArray(json.tasks)) json.tasks = [];
      return { json };
    } catch {
      const i = raw.indexOf('{');
      const j = raw.lastIndexOf('}');
      if (i !== -1 && j > i) {
        try { return { json: JSON.parse(raw.substring(i, j + 1)) }; } catch {}
      }
      return { error: 'JSONパースエラー', raw: raw.slice(0, 200) };
    }
  } catch (e) {
    return { error: '通信エラー: ' + e.message };
  }
}
