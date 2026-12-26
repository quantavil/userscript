import { afterEach, describe, expect, test } from 'bun:test';
import { backgroundUrl } from '../src/dom/tiles.ts';
import { elementSignature } from '../src/dom/watch.ts';
import { samplesSelector } from '../src/flows/setup.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const matched = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.id);
const byId = (id: string) => document.querySelector(`#${id}`) as Element;

describe('samplesSelector', () => {
  test('widens a picked picture to its sibling pictures only', () => {
    document.body.innerHTML =
      '<div class="tips"><img id="a"><img id="b"><div><img id="nested"></div></div><img id="other">';
    expect(matched(samplesSelector(byId('a')))).toEqual(['a', 'b']);
  });

  test('keeps a picked box as it is instead of matching the boxes beside it', () => {
    document.body.innerHTML = '<div id="bg"></div><div id="tips"><img><img></div>';
    expect(matched(samplesSelector(byId('tips')))).toEqual(['tips']);
  });

  test('does not widen a CSS-background sample into non-picture siblings', () => {
    document.body.innerHTML =
      '<div class="tips"><div id="sample" style="background-image: url(s.png)"></div><div id="label">Click in order</div></div>';
    expect(matched(samplesSelector(byId('sample')))).toEqual(['sample']);
  });

  test('does not widen a sample directly inside body', () => {
    document.body.innerHTML = '<img id="a"><img id="b">';
    expect(matched(samplesSelector(byId('a')))).toEqual(['a']);
  });
});

describe('backgroundUrl', () => {
  test('returns null instead of throwing on a malformed URL', () => {
    document.body.innerHTML = '<div id="bad" style=\'background-image: url("http://[invalid")\'></div>';
    expect(backgroundUrl(byId('bad'))).toBeNull();
  });
});

describe('elementSignature', () => {
  test('changes when a CSS-background captcha gets a new picture', () => {
    document.body.innerHTML = '<div id="bg" style="background-image: url(one.png)"></div>';
    const el = byId('bg') as HTMLElement;
    const before = elementSignature(el);
    el.style.backgroundImage = 'url(two.png)';
    expect(elementSignature(el)).not.toBe(before);
  });
});
