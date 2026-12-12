// Must analyze CLEAN: ../nullable_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
// Function aliases are `JSFunction`, and `JSFunction?` where the alias is nullable.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/nullable.dart';

void main() {
  final Maybe<JSNumber> none = accept(null);
  final Maybe<JSNumber> some = accept('x'.toJS);
  final Pairs<JSString, JSNumber>? pairs = accepts<JSNumber>(1.toJS, ((JSNumber x) {}).toJS);
  final Slot<JSNumber> slot = Slot<JSNumber>(current: null, maybe: 'm'.toJS);
  final JSNumber? current = slot.current;
  // A nullable function alias takes null; the plain one does not.
  final Handler<JSNumber>? kept = on<JSNumber>(null, null, null, null, ((JSNumber x) {}).toJS, null);
  on<JSString>(
    ((JSString s) {}).toJS,
    (() {}).toJS,
    ((JSString s, [JSNumber? a, JSNumber? b, JSNumber? c, JSNumber? d, JSNumber? e]) => s).toJS,
    ((JSAny? x) => x).toJS,
    ((JSString x) {}).toJS,
    ((JSString s) {}).toJS,
  );
  final Hooks hooks = Hooks(before: null, after: null, strict: null);
  final Done? after = hooks.after;
  print([none, some, pairs, current, kept, hooks, after]);
}
