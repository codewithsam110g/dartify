// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): `Maybe<string>` is a string or
// null, and 42 is neither (DAR-010).
import 'package:dc/generics/triggers.dart';

void main() {
  accept(42);
}
