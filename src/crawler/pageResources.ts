import { loadHtml } from "./loadHtml.js";

export type DetectedLibrary = {
  /** npm package name, or "wordpress" for WordPress core. */
  name: string;
  version: string;
};

/** Elements that load or submit to a URL; plain links and canonical URLs are not mixed content. */
const RESOURCE_ATTRIBUTES: Array<[selector: string, attribute: string]> = [
  ['link[rel~="stylesheet"][href]', "href"],
  ["script[src]", "src"],
  ["img[src]", "src"],
  ["iframe[src]", "src"],
  ["video[src], audio[src], source[src]", "src"],
  ["object[data]", "data"],
  ["form[action]", "action"],
];

const EXACT_VERSION = /[@/_-]v?\d+\.\d+\.\d+/;

function resolveUrl(value: string | undefined, baseUrl: string): URL | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed, baseUrl);
  } catch {
    return null;
  }
}

/** http:// resources and forms on a page that is served over https. */
export function findMixedContent(html: string, pageUrl: string): string[] {
  if (!pageUrl.startsWith("https:")) return [];
  const { $ } = loadHtml(html);
  const urls = new Set<string>();
  for (const [selector, attribute] of RESOURCE_ATTRIBUTES) {
    $(selector).each((_, element) => {
      const url = resolveUrl($(element).attr(attribute), pageUrl);
      if (url?.protocol === "http:") urls.add(url.toString());
    });
  }
  return [...urls];
}

/**
 * Scripts from another origin that have a fixed version but no integrity hash. Scripts without an
 * exact version (tag managers, analytics) change at any time, so a hash would break them.
 */
export function findScriptsWithoutIntegrity(html: string, pageUrl: string): string[] {
  const { $ } = loadHtml(html);
  const { origin } = new URL(pageUrl);
  const urls = new Set<string>();
  $("script[src]:not([integrity])").each((_, element) => {
    const url = resolveUrl($(element).attr("src"), pageUrl);
    if (!url || url.origin === origin || !EXACT_VERSION.test(url.pathname)) return;
    urls.add(url.toString());
  });
  return [...urls];
}

const VERSION = String.raw`(\d+\.\d+\.\d+)(?![\w.-])`;

/** Banners and globals in which a library states its own version. */
const NAMED_PATTERNS: Array<[name: string, pattern: RegExp]> = [
  ["jquery", new RegExp(String.raw`\bjQuery (?:JavaScript Library )?v${VERSION}`, "g")],
  ["jquery", /\/jquery-(\d+\.\d+\.\d+)(?:\.slim)?(?:\.min)?\.js/g],
  ["jquery", /\/jquery(?:\.min)?\.js\?ver=(\d+\.\d+\.\d+)/g],
  ["jquery-ui", new RegExp(String.raw`\bjQuery UI - v${VERSION}`, "g")],
  ["jquery-ui", /code\.jquery\.com\/ui\/(\d+\.\d+\.\d+)\//g],
  ["bootstrap", new RegExp(String.raw`\bBootstrap v${VERSION}`, "g")],
  ["angular", new RegExp(String.raw`\bAngularJS v${VERSION}`, "g")],
  ["next", /\bwindow\.next\s*=\s*\{\s*version:\s*["'](\d+\.\d+\.\d+(?:-[\w.]+)?)["']/g],
  ["wordpress", /<meta\s[^>]{0,200}content=["']WordPress (\d+\.\d+(?:\.\d+)?)["']/gi],
];

const NPM_CDN_PATTERN =
  /(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/((?:@[\w.-]{1,100}\/)?[\w.-]{1,100})@(\d+\.\d+\.\d+)(?=[/"'?])/g;
const LIBS_CDN_PATTERN =
  /(?:cdnjs\.cloudflare\.com|ajax\.googleapis\.com)\/ajax\/libs\/([\w.-]{1,100})\/(\d+\.\d+\.\d+)\//g;

/**
 * The Next.js Pages Router client keeps its version in a module constant, followed by the router
 * event emitter: `version = "15.1.2", …, emitter = mitt()`, or by the router export in older builds. Only valid in the chunk that reads
 * `__NEXT_DATA__`, because the constant itself is too generic.
 */
const NEXT_PAGES_ROUTER_PATTERN =
  /[\w$]="(\d+\.\d+\.\d+(?:-[\w.]+)?)",(?:[\w$]+=\(0,[\w$]+\.default\)\(\)|[\w$]+\.router=)/g;

/** cdnjs and Google Hosted Libraries use their own names; only names known to match npm are mapped. */
const LIBS_CDN_TO_NPM: Record<string, string> = {
  "angular.js": "angular",
  angularjs: "angular",
  axios: "axios",
  dompurify: "dompurify",
  "handlebars.js": "handlebars",
  jquery: "jquery",
  jqueryui: "jquery-ui",
  "lodash.js": "lodash",
  "moment.js": "moment",
  "twitter-bootstrap": "bootstrap",
};

/** Libraries whose exact version is visible in HTML or JavaScript. */
export function detectLibraries(text: string): DetectedLibrary[] {
  const found = new Map<string, DetectedLibrary>();
  const add = (name: string, version: string): void => {
    found.set(`${name}@${version}`, { name, version });
  };
  for (const [name, pattern] of NAMED_PATTERNS) {
    for (const match of text.matchAll(pattern)) add(name, match[1]);
  }
  if (text.includes("__NEXT_DATA__")) {
    for (const match of text.matchAll(NEXT_PAGES_ROUTER_PATTERN)) add("next", match[1]);
  }
  for (const match of text.matchAll(NPM_CDN_PATTERN)) add(match[1], match[2]);
  for (const match of text.matchAll(LIBS_CDN_PATTERN)) {
    const name = LIBS_CDN_TO_NPM[match[1].toLowerCase()];
    if (name) add(name, match[2]);
  }
  return [...found.values()];
}
