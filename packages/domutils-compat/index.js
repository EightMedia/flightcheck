export * from "domutils-v4";

/** @deprecated Use these methods from `domhandler` directly. Kept for cheerio 1.2 / css-select 5. */
export {
  isTag,
  isCDATA,
  isText,
  isComment,
  isDocument,
  hasChildren,
} from "domhandler";
