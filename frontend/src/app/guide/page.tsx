import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { Marked, Renderer } from "marked";
import type { Metadata } from "next";
import Logo from "@/components/Logo";
import { guideAssets, guideRoot } from "@/lib/guide";
import "./guide.css";

export const metadata: Metadata = {
  title: "BrainLoop — The Field Guide",
  description: "Understand the signal. Build the intelligence.",
};

function resourceHref(href: string) {
  if (href.startsWith("#") || /^https?:\/\//i.test(href)) return href;
  const file = basename(href);
  return guideAssets.has(file) ? "/guide/media/" + encodeURIComponent(file) : "#contents";
}

export default async function Guide() {
  const markdown = await readFile(resolve(guideRoot, "docs/FIELD_GUIDE.md"), "utf8");
  const parser = new Marked({
    renderer: {
      html: () => "",
      heading({ depth, text, tokens }) {
        const id = text.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/ +/g, "-");
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link(token) {
        return Renderer.prototype.link.call(this, { ...token, href: resourceHref(token.href) });
      },
      image(token) {
        return Renderer.prototype.image.call(this, { ...token, href: resourceHref(token.href) });
      },
    },
  });
  const html = await parser.parse(markdown);
  return <div className="field-guide">
    <header className="guide-shell"><div>
      <a href="/#overview" aria-label="BrainLoop overview"><Logo width={125}/></a>
      <a href="#contents">Contents</a>
      <a href="/guide/media/FIELD_GUIDE.md">Markdown</a>
    </div></header>
    <main className="guide-page">
      <article className="guide-article" dangerouslySetInnerHTML={{ __html: html }}/>
    </main>
  </div>;
}
