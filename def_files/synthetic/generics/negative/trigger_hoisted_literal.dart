// Must FAIL analysis (ARGUMENT_TYPE_NOT_ASSIGNABLE): the inline object type is
// generic, so `Box<String>` holds a string (DAR-011).
import 'package:dc/generics/triggers.dart';

void main() {
  Box<String>(value: 42);
}
