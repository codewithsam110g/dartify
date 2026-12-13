// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): `f` takes `Pair<string, string>`,
// whatever `T` it is called with, and `Pair<String, num>` is another type (DAR-009).
import 'package:dc/generics/triggers.dart';

void main() {
  f<num>(Pair<String, num>(a: 'a', b: 1));
}
