// Must analyze CLEAN: ../names_ok.dart against the dart:js_interop output (`--target js_interop`, D-06).
// A function alias is a `JSFunction` that keeps its type parameters in its name only.
import 'dart:js_interop';

import 'package:dc/js_interop/generics/names.dart';

void main() {
  final B<Bound, Bound> b = A<Bound, Bound>();
  final Form<Bound> form = Form<Bound>(v: Bound(id: 1));
  final Fn<JSNumber> fn = ((JSNumber x) => <JSNumber>[x].toJS).toJS;
  final Bound same = identity<Bound>(Bound(id: 2));
  final Bound alsoSame = sameFn(same);
  print([b, form, fn, alsoSame]);
}

Bound sameFn(Bound x) => same<Bound>(x);
