// The one place that asks Gemini for text. Commentary and "Ask the match" use it.

export class OverLimit extends Error {}

type Request = {
  model: string;
  rules: string; // what the AI must do
  input: string; // what it gets
  shape: object; // the JSON it must answer with
  timeoutMs: number;
};

// Returns the JSON from the AI. Throws if there is no usable answer.
export async function askGemini(apiKey: string, { model, rules, input, shape, timeoutMs }: Request): Promise<any> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: rules }] },
        contents: [{ role: 'user', parts: [{ text: input }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: shape },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (response.status === 429) throw new OverLimit('over the free limit');
  if (!response.ok) throw new Error(`AI answered ${response.status}`);
  const data = (await response.json()) as any;
  const parts: { text?: string }[] = data.candidates?.[0]?.content?.parts ?? [];
  return JSON.parse(parts.map((part) => part.text ?? '').join(''));
}

const REST_MS = 60_000; // after "over the limit", leave that model alone

// Tries the models in order until one answers. Returns null if all fail. Each
// model has its own free limit, so a second one is a real backup.
export function createFallback(models: string[]) {
  const restUntil = new Map<string, number>();
  return async function tryModels<T>(ask: (model: string) => Promise<T>): Promise<T | null> {
    for (const model of models) {
      if (Date.now() < (restUntil.get(model) ?? 0)) continue;
      try {
        return await ask(model);
      } catch (error) {
        if (error instanceof OverLimit) restUntil.set(model, Date.now() + REST_MS);
        console.error(`${model} failed:`, (error as Error).message);
      }
    }
    return null;
  };
}
