# BrainLoop · Monochrome Precision

## Creative exploration

**A · Monochrome Precision.** Porcelain page, carbon text, graphite rules and a black scientific instrument. A wide, optically balanced BrainLoop wordmark anchors Overview. “Brain” and “Loop” have adjacent tones. The operational graphic maps recorded EEG, people, classifier versions and evaluation as a directed workflow. Silver traces and amber candidate marks are legible at a glance. A single geometric sans carries the interface and large digits establish the evidence hierarchy.

**B · OpenBaze-derived.** Black ground, near-black inset surfaces, chalk text, purple focus and white actions. A title-first masthead, thin navigation indicator and optional contextual inspector follow the structure measured in OpenBaze. This gives graphs and annotations a consistent low-light surround. Applying its black hierarchy throughout BrainLoop would compress the difference between the editorial workspaces and the EEG instrument. Elevated reading sheets would also compete with the high-contrast wordmark. Source reviewed read-only at `4cc82dd`: `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`, `components/shell/AppFrame.tsx` and `components/workspace/ResearchGraph.tsx`.

**Decision.** Use A. Its white reading surface gives the monochrome wordmark and large report numerals room, while the inverse scope establishes a clear scientific boundary. Carry over principles measured in B: contrast and spacing establish hierarchy, an underline carries selection, controls use short transitions and exact labels accompany measurement marks. The supplied OpenBaze Colorways ZIP reinforced the practice of preparing inverse and single-ink assets with distinct uses for each tone. BrainLoop’s letterforms derive from the supplied BrainLoop wordmark images.

## Identity and type

The supplied images guide the wordmark’s proportions, open counters and tonal split. BrainLoop’s SVG letterforms are hand drawn and have transparent, light-ground and dark-ground variants. The compact treatment uses the same geometry. The favicon uses the B letterform. Geist is a locally served geometric sans for interface text. System monospace is reserved for identifiers, channels and time. The wordmark is bespoke lettering with no claim about the source image’s font. The font’s third-party license accompanies the bundled WOFF2. [Geist font project](https://github.com/vercel/geist-font)

Use 16 px body text, 13–14 px secondary copy and compact 10–12 px scope coordinates. Workspace display type ranges from 36 to 68 px, uses tight tracking and weight 550–600. Tabular digits align quantities. Section labels use sentence case.

## Surfaces and semantic marks

- Porcelain `#fafafa`, paper `#ffffff`, and silver-white `#f0f0f1` form the reading surfaces. Carbon `#18181b` carries text. Graphite `#27272a` carries emphasis. Secondary text uses `#55555f`. Rules use `#d4d4d8` and interactive outlines use `#777780`.
- Obsidian `#09090b` and a graphite grid belong to the EEG scope. Silver `#e1e1e5` draws the signal. Amber `#f0b768` marks candidate intervals and the labelled, dashed threshold. Time and channel labels are separated from traces.
- Primary actions use carbon fill and white text, with the inverse treatment inside the scope. Focus uses high-contrast blue, with a light ring on the scope. Error and refused-gate copy uses deep rust `#8d3326`. Confirmed gate success uses dark green `#256044`. Labels and line treatments carry meaning independently of color.

## Composition and interaction

The grid has a 1440 px content maximum and 4, 8, 12, 16, 24, 32, 48 and 64 px spacing. Square-edged reading and scope surfaces take precedence. Button and input corners use 4 px. The shell reflows to a two-row desktop navigation at 1050 px and a six-item workspace grid at 740 px. The evidence index moves into the document flow on mobile, where the signal gutter keeps its own narrow fixed column.

Overview uses an asymmetrical editorial opening. Monitoring gives most width to the instrument. Event Review prioritizes evidence above annotation and hides methodology in disclosure. Adaptive leads with the primary gate, grouped by data provenance. Chat keeps the composer near the reading path and Journal uses a single chronological register.

Controls use a maximum 140 ms visual transition and retain pressed, disabled, busy and keyboard-visible focus states. Reduced-motion preferences suppress transitions. There is no ambient animation.

## Scientific graphics

Waveform lanes share one labelled linear gain per view in µV. Raw preview requests short full-resolution slices inside the API point limit. Replay frames use the existing backend-provided filtered samples and actual time windows. Overlap is resolved by drawing only the new samples in successive windows. Rendering retains the minima and maxima of the data received when aggregating into pixel bins. Candidate shading refers to event intervals. Classifier scores are uncalibrated. The workflow graphic describes operations and their available data, independently of the measured signal.
