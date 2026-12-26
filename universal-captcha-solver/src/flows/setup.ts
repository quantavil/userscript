import { isTextField } from '../dom/fill.ts';
import { pickElement, selectorFor } from '../dom/picker.ts';
import { tileSources } from '../dom/tiles.ts';
import { editor, settingsTab, toast } from '../ui/state.ts';

const imageProblem = (el: Element): string | null =>
  el instanceof HTMLImageElement ||
  el instanceof HTMLCanvasElement ||
  el instanceof SVGSVGElement ||
  getComputedStyle(el).backgroundImage !== 'none'
    ? null
    : 'Pick the captcha picture itself (an image, canvas or svg). ↑ selects the parent';

/** Grids may also be a container of separate tile pictures (hCaptcha). */
const gridProblem = (el: Element): string | null =>
  imageProblem(el) === null || tileSources(el).length > 0
    ? null
    : 'Pick the grid picture, or the box holding the tile pictures. ↑ selects the parent';

const questionProblem = (el: Element): string | null =>
  el.textContent?.trim() ? null : 'Pick the question text. ↑ selects the parent';

/** A picture, or a question written as text (a wrapper around a picture is neither). */
const isPicture = (el: Element) => imageProblem(el) === null;
const captchaProblem = (el: Element): string | null =>
  isPicture(el) || (el.textContent?.trim() && !el.querySelector('img, canvas, svg')) ? null : imageProblem(el);

const fieldProblem = (el: Element): string | null =>
  isTextField(el) ? null : 'Pick the text box where the answer is typed';

/** Guided two-click setup; ends in the rule editor so scope and options can be reviewed. */
export async function configureCurrentPage(): Promise<void> {
  settingsTab.value = null;
  const captcha = await pickElement('Step 1 of 2: click the captcha picture or question', captchaProblem);
  if (!captcha) return toast('Setup cancelled');
  // Click and rotate captchas have no answer box; skipping the step leads to those.
  const input = await pickElement('Step 2 of 2: click the answer box (Esc if there is none)', fieldProblem);
  const typed = isPicture(captcha.el) ? 'text' : 'question';
  editor.value = {
    pattern: location.hostname,
    rule: { kind: input ? typed : 'click', captcha: captcha.selector, input: input?.selector ?? '' },
  };
}

const textProblem = (el: Element): string | null =>
  el.textContent?.trim() ? null : 'Pick the text that says what to select. ↑ selects the parent';

/**
 * Widens one picked tile to a selector matching every tile: tag + classes, if that yields a
 * square number of elements (9, 16…) that includes the pick. Falls back to the unique selector.
 */
export function tilesSelector(el: Element): string {
  const classes = [...el.classList].filter((c) => !c.startsWith('ucs-')).map((c) => `.${CSS.escape(c)}`);
  const candidates = [el.localName + classes.join(''), ...classes.map((c) => el.localName + c)];
  for (const sel of candidates) {
    const all = [...document.querySelectorAll(sel)];
    const side = Math.round(Math.sqrt(all.length));
    if (side >= 2 && side * side === all.length && all.includes(el)) return sel;
  }
  return selectorFor(el);
}

/**
 * Guided setup for image-grid captchas (pick the image, then a tile, the challenge text and the
 * Verify button; Esc skips the optional steps). Run it inside the frame that shows the grid.
 */
export async function configureGridPage(): Promise<void> {
  settingsTab.value = null;
  const captcha = await pickElement('Step 1 of 4: click the grid image', gridProblem);
  if (!captcha) return toast('Setup cancelled');
  const tile = await pickElement('Step 2 of 4: click any one tile (Esc: click by position instead)');
  const instruction = await pickElement('Step 3 of 4: click the "Select all…" text (Esc to skip)', textProblem);
  const submit = await pickElement('Step 4 of 4: click the Verify button (Esc to skip)');
  editor.value = {
    pattern: `${location.hostname}${location.pathname}`,
    rule: {
      kind: 'grid',
      captcha: captcha.selector,
      // A container of tiles (not one picture) means the grid must be built from the tiles.
      compose: imageProblem(captcha.el) !== null,
      input: '',
      tiles: tile ? tilesSelector(tile.el) : '',
      instruction: instruction?.selector ?? '',
      submit: submit?.selector ?? '',
    },
  };
}

export type PickField =
  | 'captcha'
  | 'input'
  | 'submit'
  | 'tiles'
  | 'instruction'
  | 'samples'
  | 'turnButton'
  | 'audioButton'
  | 'imageButton'
  | 'audioSource'
  | 'audioInput'
  | 'checkbox';

const samplesProblem = (el: Element): string | null =>
  imageProblem(el) === null || tileSources(el).length > 0
    ? null
    : 'Pick one of the sample pictures or the box holding them';

/**
 * Widens a picked sample picture to every same-tag sibling in its parent (GeeTest's icon tips are
 * sibling <img>s), so the strip has all of them in reading order.
 */
function samplesSelector(el: Element): string {
  const parent = el.parentElement;
  const siblings = parent ? [...parent.children].filter((c) => c.localName === el.localName) : [];
  if (parent && siblings.length > 1 && siblings.includes(el)) {
    try {
      const base = selectorFor(parent);
      const sel = `${base} ${el.localName}`;
      const found = [...document.querySelectorAll(sel)];
      if (found.length === siblings.length && found.every((n) => n.parentElement === parent)) return sel;
    } catch {
      /* fall through to the single-element selector */
    }
  }
  return selectorFor(el);
}

const audioProblem = (el: Element): string | null =>
  el instanceof HTMLAudioElement ||
  el instanceof HTMLSourceElement ||
  (el instanceof HTMLAnchorElement && Boolean(el.href))
    ? null
    : 'Pick the <audio> element or the download link. ↑ selects the parent';

/** Re-pick one selector while the editor is open. */
export async function repick(field: PickField): Promise<void> {
  const labels: Record<PickField, string> = {
    captcha: 'Click the captcha image',
    input: 'Click the answer box',
    submit: 'Click the submit button',
    tiles: 'Click any one tile',
    instruction: 'Click the challenge text',
    samples: 'Click one of the sample images (in order)',
    turnButton: 'Click the button that turns the picture',
    audioButton: 'Click the audio (headphones) button',
    imageButton: 'Click the back-to-pictures button',
    audioSource: 'Click the audio download link',
    audioInput: 'Click the audio answer box',
    checkbox: 'Click the checkbox (inside its frame)',
  };
  const checks: Partial<Record<PickField, (el: Element) => string | null>> = {
    captcha:
      editor.value?.rule.kind === 'grid'
        ? gridProblem
        : editor.value?.rule.kind === 'question'
          ? questionProblem
          : imageProblem,
    input: fieldProblem,
    audioInput: fieldProblem,
    audioSource: audioProblem,
    instruction: textProblem,
    samples: samplesProblem,
  };
  const picked = await pickElement(labels[field], checks[field]);
  const current = editor.value;
  if (!picked || !current) return;
  const selector =
    field === 'tiles' ? tilesSelector(picked.el) : field === 'samples' ? samplesSelector(picked.el) : picked.selector;
  editor.value = { ...current, rule: { ...current.rule, [field]: selector } };
}
