// Must FAIL analysis, once per marked call: ../constructors.dart against the dart:js_interop output (D-06).
import 'dart:js_interop';

import 'package:dc/js_interop/generics/constructors.dart';
import 'package:dc/js_interop/generics/constructors_sub.dart';

void main() {
  Foo<JSString>(42.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Pair<JSNumber, JSString>(1.toJS, 's'.toJS); // twice: `Pair(JSString a, JSNumber b)`
  Twice<JSNumber, JSString>(1.toJS, 'x'.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Bnd<Shape>('not a shape'.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Sub(42.toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Sub2<JSBoolean>(<JSString>['x'.toJS].toJS); // ARGUMENT_TYPE_NOT_ASSIGNABLE: a JSArray<JSString>
}
