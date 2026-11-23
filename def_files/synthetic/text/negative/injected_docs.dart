// Must FAIL analysis, once per marked call: documentation text that tries to end its comment (every
// line terminator TypeScript recognises) and declare something must not declare it (CA-32, DAR-022).
import 'package:dc/hostile/main.dart';

void main() {
  injectedDocLF(); // UNDEFINED_FUNCTION
  injectedDocCR(); // UNDEFINED_FUNCTION
  injectedDocCRLF(); // UNDEFINED_FUNCTION
  injectedDocLS(); // UNDEFINED_FUNCTION
  injectedDocPS(); // UNDEFINED_FUNCTION
}
