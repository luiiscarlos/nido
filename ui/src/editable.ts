// The text of an editable element, as what is sent and checked: one line per block or break.

/** A position as the selection gives it. */
type Place = [node: Node, offset: number];

/** What the text comes from, in order, and where each piece starts in it. */
type Pieces = { node: Text | HTMLBRElement; start: number }[];

const isBlock = (node: Node): node is Element => node instanceof Element && /^(DIV|P|UL|OL|LI|BLOCKQUOTE)$/.test(node.tagName);

/** What goes before an item of a list when there is only text. */
const bullet = (item: Element) => (item.parentElement?.tagName === "OL" ? `${[...item.parentElement.children].indexOf(item) + 1}. ` : "- ");

/** `at`: where `point` is in the text, if it was asked. */
export function read(root: HTMLElement, point?: Place) {
  const pieces: Pieces = [];
  let text = "";
  // The line has something that has not ended yet: the next block ends it.
  let open = false;
  let at = 0;
  const end = () => {
    if (open) text += "\n";
    open = false;
  };
  const walk = (parent: Node) => {
    parent.childNodes.forEach((node, i) => {
      if (point?.[0] === parent && point[1] === i) at = text.length;
      if (node instanceof Text) {
        if (point?.[0] === node) at = text.length + point[1];
        if (node.length === 0) return;
        pieces.push({ node, start: text.length });
        text += node.data;
        open = !node.data.endsWith("\n");
      } else if (node instanceof HTMLBRElement) {
        pieces.push({ node, start: text.length });
        text += "\n";
        open = false;
      } else if (isBlock(node)) {
        end();
        if (node.tagName === "LI") text += bullet(node);
        walk(node);
        end();
      } else walk(node);
    });
    // After the break that ends a line is still that line.
    if (point?.[0] === parent && point[1] > 0 && point[1] === parent.childNodes.length) at = text.length - (open || parent === root ? 0 : 1);
  };
  walk(root);
  // The last line has no end of its own.
  if (!open) text = text.replace(/\n$/, "");
  return { text, pieces, at: Math.min(at, text.length) };
}

/** Where an offset of the text is. Between two pieces, `last` takes the end of the first one. */
function placeOf(root: HTMLElement, pieces: Pieces, offset: number, last: boolean): Place {
  const holds = ({ node, start }: Pieces[number]) => start <= offset && offset <= start + (node instanceof Text ? node.length : 0);
  const piece = last ? pieces.find(holds) : pieces.filter(holds).at(-1);
  if (!piece) return [root, root.childNodes.length];
  const { node, start } = piece;
  return node instanceof Text ? [node, offset - start] : [node.parentNode!, [...node.parentNode!.childNodes].indexOf(node)];
}

export function rangeOf(root: HTMLElement, pieces: Pieces, start: number, end: number) {
  const range = document.createRange();
  range.setStart(...placeOf(root, pieces, start, false));
  range.setEnd(...placeOf(root, pieces, end, start < end));
  return range;
}

/** What is selected, as offsets of the text. `null`: nothing of `root`. */
export function selected(root: HTMLElement): [start: number, end: number] | null {
  const selection = getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  return [read(root, [range.startContainer, range.startOffset]).at, read(root, [range.endContainer, range.endOffset]).at];
}

export function select(root: HTMLElement, start: number, end = start) {
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(rangeOf(root, read(root).pieces, start, end));
}

/** Sanitised HTML as elements for `fill`, in a document where nothing loads or runs. */
function parse(html: string): HTMLElement {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  // The field shows each break and space as written, and the ones between tags mean nothing.
  const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const empty: Node[] = [];
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    if (!/[\r\n]/.test(node.data)) continue;
    if (node.data.trim() === "") empty.push(node);
    else node.data = node.data.replace(/\s*[\r\n]\s*/g, " ");
  }
  empty.forEach((node) => node.parentNode!.removeChild(node));
  // What wraps it all (nido's own, or Gmail's) would pile up each time it is opened.
  let root: HTMLElement = body;
  while (root.childNodes.length === 1 && root.firstChild instanceof HTMLDivElement && !root.firstChild.hasAttribute("style") && [...root.firstChild.children].some(isBlock)) root = root.firstChild;
  return root;
}

/** The text of sanitised HTML, as it will be in the field. */
export const textOf = (html: string) => read(parse(html)).text;

/** Shows `html` or, without it, `text`, one block per line as the browser writes them. */
export function fill(root: HTMLElement, text: string, html: string | null) {
  if (html) return root.replaceChildren(...parse(html).childNodes);
  root.replaceChildren(
    ...(text === "" ? [] : text.split("\n")).map((line) => {
      const block = document.createElement("div");
      block.append(line === "" ? document.createElement("br") : line);
      return block;
    }),
  );
}
