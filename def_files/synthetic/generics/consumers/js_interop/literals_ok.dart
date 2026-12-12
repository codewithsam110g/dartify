// Must analyze CLEAN: ../literals_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/literals.dart';

void main() {
  final JSString viaFn = fn<JSString>(Box<JSString>(value: 'x'.toJS));
  // `Box<T>` and the inline object types of `fn` and `walk` are one declaration.
  final Box<JSNumber> walked = walk<JSNumber>(
    Tree<JSNumber>(value: 1.toJS, children: <Tree<JSNumber>>[Tree<JSNumber>(value: 2.toJS, children: <Tree<JSNumber>>[].toJS)].toJS),
  );
  final JSNumber other = fn<JSNumber>(walked);
  print([viaFn, other]);
}
