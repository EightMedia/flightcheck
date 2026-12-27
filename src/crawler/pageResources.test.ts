import { describe, expect, it } from "vitest";
import { detectLibraries, findMixedContent, findScriptsWithoutIntegrity } from "./pageResources.js";

const PAGE = "https://example.com/about";

describe("findMixedContent", () => {
  it("finds http:// resources and forms on an https page", () => {
    const html = `
      <link rel="stylesheet" href="http://cdn.test/a.css">
      <script src="http://cdn.test/a.js"></script>
      <img src="http://cdn.test/a.png">
      <iframe src="http://embed.test/"></iframe>
      <form action="http://example.com/login"></form>`;
    expect(findMixedContent(html, PAGE)).toEqual([
      "http://cdn.test/a.css",
      "http://cdn.test/a.js",
      "http://cdn.test/a.png",
      "http://embed.test/",
      "http://example.com/login",
    ]);
  });

  it("ignores ordinary links, canonical URLs and relative or https resources", () => {
    const html = `<link rel="canonical" href="http://example.com/"><a href="http://other.test/">x</a>
      <img src="/a.png"><script src="//cdn.test/a.js"></script><img src="https://cdn.test/a.png">`;
    expect(findMixedContent(html, PAGE)).toEqual([]);
  });

  it("does not apply to pages that are served over http", () => {
    expect(findMixedContent('<img src="http://cdn.test/a.png">', "http://example.com/")).toEqual([]);
  });
});

describe("findScriptsWithoutIntegrity", () => {
  it("finds fixed-version scripts from another origin", () => {
    const html = `<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>
      <script src="//cdn.jsdelivr.net/npm/swiper@11.0.5/swiper-bundle.min.js"></script>`;
    expect(findScriptsWithoutIntegrity(html, PAGE)).toEqual([
      "https://code.jquery.com/jquery-3.7.1.min.js",
      "https://cdn.jsdelivr.net/npm/swiper@11.0.5/swiper-bundle.min.js",
    ]);
  });

  it("ignores protected, own and self-updating scripts, where integrity is present or impossible", () => {
    const html = `<script src="https://code.jquery.com/jquery-3.7.1.min.js" integrity="sha256-abc"></script>
      <script src="/lib/jquery-3.7.1.min.js"></script>
      <script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC"></script>
      <script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>`;
    expect(findScriptsWithoutIntegrity(html, PAGE)).toEqual([]);
  });
});

describe("detectLibraries", () => {
  it.each([
    ["/*! jQuery v3.4.1 | (c) JS Foundation */", "jquery", "3.4.1"],
    ["/*! jQuery UI - v1.12.1 - 2016-09-14", "jquery-ui", "1.12.1"],
    ["/*!\n  * Bootstrap v4.3.0 (https://getbootstrap.com/)", "bootstrap", "4.3.0"],
    ["/*\n AngularJS v1.8.2\n", "angular", "1.8.2"],
    ['window.next={version:"15.1.2",appDir:!0}', "next", "15.1.2"],
    // Pages Router: the version is a module constant next to the event emitter.
    ['getElementById("__NEXT_DATA__");let G="15.1.2",X=(0,E.default)(),q=e=>[]', "next", "15.1.2"],
    ['$="13.5.6",J=(0,A.default)(),x=()=>{};"__NEXT_DATA__"', "next", "13.5.6"],
    // Older builds assign it to the module's exports.
    ['t.version="13.2.4",t.router=n;let W=S.default();"__NEXT_DATA__"', "next", "13.2.4"],
    ['<meta name="generator" content="WordPress 6.4.1" />', "wordpress", "6.4.1"],
    ['<meta content="WordPress 6.4" name="generator">', "wordpress", "6.4"],
    ['<script src="https://code.jquery.com/jquery-3.4.1.min.js">', "jquery", "3.4.1"],
    ['<script src="https://code.jquery.com/ui/1.12.1/jquery-ui.min.js">', "jquery-ui", "1.12.1"],
    ['<script src="/wp-includes/js/jquery/jquery.min.js?ver=3.4.1">', "jquery", "3.4.1"],
    ['<script src="https://ajax.googleapis.com/ajax/libs/angularjs/1.8.2/angular.min.js">', "angular", "1.8.2"],
    ['<script src="https://cdnjs.cloudflare.com/ajax/libs/twitter-bootstrap/3.3.7/js/bootstrap.min.js">', "bootstrap", "3.3.7"],
    ['<script src="https://cdn.jsdelivr.net/npm/@scope/lib@1.2.3/x.js">', "@scope/lib", "1.2.3"],
    ['<script src="https://unpkg.com/lodash@4.17.20/lodash.min.js">', "lodash", "4.17.20"],
  ])("reads the version from %s", (text, name, version) => {
    expect(detectLibraries(text)).toEqual([{ name, version }]);
  });

  it("does not mistake another module constant for the Next.js version", () => {
    expect(detectLibraries('let G="15.1.2",X=(0,E.default)()')).toEqual([]);
  });

  it("does not guess when no exact version is shown", () => {
    expect(
      detectLibraries('<script src="https://unpkg.com/lodash@4/lodash.js"></script> We like jQuery and /wp-content/ v2.0.0')
    ).toEqual([]);
  });
});
