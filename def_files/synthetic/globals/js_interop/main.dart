// The cross-file global probe against the dart:js_interop output (D-06): the same calls
// as ../main.dart, written against extension types. Lib types lower to JavaScript types
// (Array to JSArray, String to JSString, ...), so the augmentations are extensions on
// those, and Dart values cross with `toJS` and `toDart`. Expected output: ../main.expected,
// unchanged.
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:web/web.dart' show window;
import 'package:dc/js_interop/globals_augment/a_window.dart';
import 'package:dc/js_interop/globals_companion/window.dart' as companion;
import 'package:dc/js_interop/globals_core/a_core.dart';
import 'package:dc/js_interop/globals_core/b_use.dart';
import 'package:dc/js_interop/globals_redeclared/one.dart';
import 'package:dc/js_interop/globals_split/a_counter.dart' as split_counter;
import 'package:dc/js_interop/globals_split/c_window.dart' as split_window;
import 'package:dc/js_interop/globals_merge/part1.dart';
import 'package:dc/js_interop/globals_merge/part2.dart';
import 'package:dc/js_interop/globals_merge/part3.dart';

/// How package:js printed a JavaScript array of strings: as a Dart list.
String show(JSArray<JSString>? list) => list == null ? 'null' : '${list.toDart.map((s) => s.toDart).toList()}';

void main() {
  // One Settings type holds the members of all three declarations.
  final settings = Settings(theme: 'dark', size: 3, locale: 'en', extra: true);
  configure(settings);
  print(describeSettings(settings));
  print(settings.locale);

  // The extension on package:web's Window: read, write, call.
  print(window.myProp);
  window.myProp = 'changed';
  print(window.myProp);
  print(window.version);
  print(window.ping(2, 'x'));
  print(window.ping(2));
  print(window.ping());
  print(window.add(2, 3));
  // Declared in the second file (`declare global`), owned by the first.
  print(window.other);
  window.other = false;
  print(window.other);

  // Lib types lower to JavaScript types (HD-23 for package:js): extensions on them.
  final fruit = <JSString>['apple'.toJS, 'fig'.toJS, 'kiwi'.toJS].toJS;
  print(fruit.firstOr('none'.toJS).toDart);
  print(<JSString>[].toJS.firstOr('none'.toJS).toDart);
  print(fruit.chunks(2).toDart.map(show).toList());
  print(fruit.chunks(2).toDart[1].toDart.first.toDart);
  // Collection-typed members are JavaScript arrays of JavaScript strings.
  print(show(fruit.labels));
  print(fruit.labels.toDart.first.toDart.length);
  print(show(fruit.maybeLabels));
  print(show(<JSString>[].toJS.maybeLabels));
  print(show(fruit.words()));
  print(fruit.numbers().toDart.first.toDartDouble + 1);
  print(fruit.boxes().toDart.last.value.toDart);
  print(fruit.box().value.toDart);
  // `this` in the augmentation is a `JSArray<T>` of the receiver's own element type.
  print(fruit.self().length);
  print(fruit.self().toDart.first.toDart.length);
  fruit.labels = fruit.words();
  fruit.maybeLabels = null;
  print(<JSNumber>[1.toJS, 2.toJS, 3.toJS].toJS.second().toDartInt);
  print('abc'.toJS.shout());
  print(show('education'.toJS.vowels));
  print(21.toJS.twice());
  print(true.toJS.flip());
  print(JSObject().who());
  print(globalContext.getProperty<JSFunction>('jsFn'.toJS).tag());
  // The lib types stay JavaScript types in other declarations, and what the
  // extensions return is a real array when handed back to JavaScript.
  print(joinAll(fruit.words(), <JSNumber>[1.toJS, 2.toJS].toJS));
  print(show(shoutAll(fruit)));
  print(describe('text'));

  // Interface and value companion in one file: the extension, no type.
  print(companion.WindowAugment(window).companionProp);

  // The identical redeclarations are one binding each.
  print(shared);
  print(same(3));
  print(useShared());

  // An interface and its constructor-shaped value in different files: one type.
  final counter = split_counter.Counter(5);
  print(counter.value);
  print(split_counter.Counter.zero().value);
  print(split_counter.Counter.DEFAULT);
  print(split_window.WindowAugment(window).splitProp);
}
