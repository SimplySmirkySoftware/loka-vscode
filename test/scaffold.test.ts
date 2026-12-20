import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifiedPreviewName} from '../src/scaffold.ts';

for (const [header, expected] of [
  ['class Card final {};', 'Card'],
  ['namespace past { struct Card; } namespace ui { namespace view::detail { struct Card : Base {}; }}', 'ui::view::detail::Card'],
  ['// class Card {\n/* struct Card {}; */ struct Other {};', undefined],
  ['const char *s = "namespace fake { class Card {"; class Card;', undefined],
  ['namespace app { namespace { class Card {}; } }', 'app::Card'],
  ['enum class Card {}; struct Outer { struct Card {}; };', undefined],
  ['namespace ui { void f() { char c = \'}\'; } struct Card {}; }', 'ui::Card'],
] as const) {
  test('qualifiedPreviewName scans ' + header, () => assert.equal(qualifiedPreviewName(header, 'Card'), expected));
}

test('class templates cannot supply the concrete preview type', () => {
  for (const header of [
    'template<class T> struct Card {};',
    'namespace ui { template<typename T = Box<int>> class Card final : Base {}; }',
    'template<class T> requires Enabled<T> struct Card {};',
    'template<class T> requires requires(T t) { t.draw(); } struct Card {};',
    'template<class T> struct Card; template<> struct Card<int> {};',
  ]) assert.equal(qualifiedPreviewName(header, 'Card'), undefined, header);
  assert.equal(qualifiedPreviewName('template<class T> struct Other {}; struct Card {};', 'Card'), 'Card');
  assert.equal(qualifiedPreviewName('template<class T> void f() {} struct Card {};', 'Card'), 'Card');
});

test('directives and continued macro replacements cannot supply a preview type', () => {
  for (const newline of ['\n', '\r\n']) {
    const header = ['#define INLINE struct Card {};', '  #define DECLARE() \\',
      '    namespace fake { \\', '    struct Card {}; }'].join(newline);
    assert.equal(qualifiedPreviewName(header, 'Card'), undefined);
  }
});

test('nested conditionals keep the outer #if 0 branch inactive until its own boundary', () => {
  const dead = '#if 0 /* disabled */\n#ifdef X\n#else\nstruct Card {};\n#endif\nstruct Card {};\n';
  assert.equal(qualifiedPreviewName(dead + '#endif', 'Card'), undefined);
  for (const boundary of ['#else', '#endif']) {
    const header = dead + boundary + '\nnamespace ui { struct Card {}; }\n' + (boundary === '#else' ? '#endif' : '');
    assert.equal(qualifiedPreviewName(header, 'Card'), 'ui::Card');
  }
});

test('include guards and both sides of unknown conditionals are scanned', () => {
  const header = '#ifndef CARD_HPP\n#define CARD_HPP\n#if FLAG\nstruct Card {};\n#else\nstruct Other {};\n#endif\n#endif';
  for (const stem of ['Card', 'Other']) assert.equal(qualifiedPreviewName(header, stem), stem);
});
