// Stateless proxy: the user's own key is forwarded per request and never stored or logged.
type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function POST(req: Request) {
  const { provider, key, messages, json } = (await req.json()) as {
    provider: "gemini" | "grok";
    key: string;
    messages: Msg[];
    json?: boolean;
  };
  if (!key) return Response.json({ error: "Missing API key" }, { status: 400 });

  try {
    if (provider === "gemini") {
      const sys = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
      const r = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents,
            generationConfig: json ? { responseMimeType: "application/json" } : {},
          }),
        },
      );
      const d = await r.json();
      if (!r.ok) return Response.json({ error: d.error?.message ?? "Gemini error" }, { status: r.status });
      return Response.json({ text: d.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ?? "" });
    }
    const r = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: "grok-3-mini",
        messages,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const d = await r.json();
    if (!r.ok) return Response.json({ error: d.error?.message ?? d.error ?? "Grok error" }, { status: r.status });
    return Response.json({ text: d.choices?.[0]?.message?.content ?? "" });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
