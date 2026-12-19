// Inlined (not <img>) so the SVG can use currentColor / CSS variables and
// follow the light and dark themes.
const backgrounds = import.meta.glob<string>("/src/assets/backgrounds/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

const byName = new Map(
  Object.entries(backgrounds).map(([path, svg]) => [
    path.slice(path.lastIndexOf("/") + 1, -".svg".length),
    svg,
  ])
);

/**
 * Returns the SVG markup for a post's `background` frontmatter value, which is
 * the file name (without extension) of an SVG in src/assets/backgrounds/.
 */
export function getPostBackground(
  name: string | undefined
): string | undefined {
  if (!name) return undefined;
  const svg = byName.get(name);
  if (!svg) {
    throw new Error(
      `Unknown post background "${name}". Available: ${[...byName.keys()].join(", ") || "none"}`
    );
  }
  return svg;
}
