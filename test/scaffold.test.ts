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
