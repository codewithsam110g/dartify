// Must FAIL analysis (USE_OF_VOID_RESULT): an assertion function returns
// nothing, so its result cannot be read as a bool (DAR-015).
import 'package:dc/runtime/probe.dart';

void main() {
  bool ok = assertString('x');
  if (assertTruthy(1)) {
    print(ok);
  }
}
