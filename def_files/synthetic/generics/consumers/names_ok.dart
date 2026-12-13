// Must analyze CLEAN: the public names carry the type parameters and bounds (names.d.ts).
import 'package:dc/generics/names.dart';

void main() {
  final B<Bound, Bound> b = A<Bound, Bound>();
  final Form<Bound> form = Form<Bound>(v: Bound(id: 1));
  final Fn<int> fn = (int x) => <int>[x];
  final Bound same = identity<Bound>(Bound(id: 2));
  final Bound alsoSame = sameFn(same);
  print([b, form, fn, alsoSame]);
}

Bound sameFn(Bound x) => same<Bound>(x);
