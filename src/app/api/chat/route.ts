import { NextResponse } from "next/server";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY is not configured." },
      { status: 500 },
    );
  }

  let body: { messages?: ChatMessage[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const messages = body.messages
    ?.filter(
      (message) =>
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string" &&
        message.content.trim().length > 0,
    )
    .slice(-20);

  if (!messages?.length) {
    return NextResponse.json({ error: "A message is required." }, { status: 400 });
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.7,
      messages: [
        {
          role: "system",
          content:
            "You are a careful Solana meme coin research assistant. Explain on-chain signals clearly, distinguish observations from speculation, and do not promise profits or present a token as safe. Encourage users to verify contract addresses and liquidity, and include relevant risk warnings.",
        },
        ...messages,
      ],
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    const errorMessage = data?.error?.message || "The ChatGPT API request failed.";
    return NextResponse.json({ error: errorMessage }, { status: response.status });
  }

  const message = data?.choices?.[0]?.message?.content;
  if (!message) {
    return NextResponse.json({ error: "ChatGPT returned no response." }, { status: 502 });
  }

  return NextResponse.json({ message });
}
