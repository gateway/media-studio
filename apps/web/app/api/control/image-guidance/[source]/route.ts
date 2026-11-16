import { NextResponse } from "next/server";

import {
  sendControlApiForm,
  getControlApiJson,
  sendControlApiJson,
} from "@/lib/control-api";

type Context = { params: Promise<{ source: string }> };

async function endpoint({ params }: Context) {
  return `/media/image-guidance/${encodeURIComponent((await params).source)}`;
}

function reply(result: { ok: boolean; error: string | null; data: unknown }) {
  return result.ok
    ? NextResponse.json(result.data)
    : NextResponse.json({ error: result.error }, { status: 502 });
}

export async function GET(_: Request, context: Context) {
  return reply(await getControlApiJson(await endpoint(context)));
}

export async function POST(request: Request, context: Context) {
  return reply(
    await sendControlApiForm(await endpoint(context), await request.formData()),
  );
}

export async function DELETE(request: Request, context: Context) {
  const query = new URL(request.url).searchParams;
  const revision = encodeURIComponent(query.get("revision") ?? "");
  return reply(
    await sendControlApiJson(
      `${await endpoint(context)}?revision=${revision}`,
      { method: "DELETE" },
    ),
  );
}
