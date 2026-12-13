// Must FAIL analysis, once per marked call: the arguments TypeScript rejects for the construct
// signatures of constructors.d.ts and constructors_sub.d.ts (HD-25).
import 'package:dc/generics/constructors.dart';
import 'package:dc/generics/constructors_sub.dart';

void main() {
  Foo<String>(42); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Pair<int, String>(1, 's'); // twice: `Pair(String a, int b)`
  Twice<int, String>(1, 'x'); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Bnd<Shape>('not a shape'); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Sub(42); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  Sub2<bool>(['x']); // LIST_ELEMENT_TYPE_NOT_ASSIGNABLE
}
