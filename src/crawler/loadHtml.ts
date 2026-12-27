import * as cheerio from "cheerio";

/** Deepest element nesting that is analyzed. Browsers cap the DOM at a similar depth. */
export const MAX_HTML_DEPTH = 512;

type TreeNode = { children?: TreeNode[] };

/**
 * Drop everything nested deeper than `maxDepth`. Walks level by level, so the
 * time is linear in the number of nodes. Returns whether anything was dropped.
 */
function pruneDeepNodes(root: TreeNode, maxDepth: number): boolean {
  let level: TreeNode[] = [root];
  for (let depth = 0; level.length > 0; depth += 1) {
    const next: TreeNode[] = [];
    let pruned = false;
    for (const node of level) {
      if (!node.children?.length) continue;
      if (depth >= maxDepth) {
        node.children = [];
        pruned = true;
        continue;
      }
      for (const child of node.children) next.push(child);
    }
    if (pruned) return true;
    level = next;
  }
  return false;
}

/**
 * Parse crawled HTML for querying. Selector queries in cheerio's dependencies
 * (`domutils` < 4.1) take quadratic time in the nesting depth, so an extremely
 * nested page could block the crawl. Always use this instead of `cheerio.load`.
 */
export function loadHtml(html: string): { $: cheerio.CheerioAPI; truncated: boolean } {
  const $ = cheerio.load(html);
  const truncated = pruneDeepNodes($.root().get(0) as TreeNode, MAX_HTML_DEPTH);
  return { $, truncated };
}
