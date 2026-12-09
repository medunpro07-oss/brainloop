import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { guideAssets, guideRoot } from "@/lib/guide";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return [...guideAssets.keys()].map((asset) => ({ asset }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params;
  const path = guideAssets.get(asset);
  if (!path) return new Response("Guide resource unavailable", { status: 404 });
  const body = await readFile(resolve(guideRoot, path));
  const contentType = asset.endsWith(".png") ? "image/png" :
    asset.endsWith(".svg") ? "image/svg+xml" :
      asset.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8";
  return new Response(new Uint8Array(body), { headers: { "Content-Type": contentType } });
}
