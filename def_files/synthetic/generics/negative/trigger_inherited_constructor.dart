// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): `Child extends Base<string>`
// takes a string (DAR-021).
import 'package:dc/generics/triggers.dart';

void main() {
  Child(42);
}
