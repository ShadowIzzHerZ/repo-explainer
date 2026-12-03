export type Provider = "gemini" | "grok";
export type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function ask(provider: Provider, key: string, messages: Msg[], json = false): Promise<string> {
  const r = await fetch("/api/llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, key, messages, json }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "LLM request failed");
  return d.text;
}
