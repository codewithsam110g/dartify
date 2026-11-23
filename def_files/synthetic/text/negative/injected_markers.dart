// Must FAIL analysis: private-use characters that spell the backend's own markers must not add a name
// to an import's `show` list or turn into a type (CA-12), and an `export * as` alias must not declare.
import 'package:dc/hostile/main.dart';

void main() {
  injectedPua(); // UNDEFINED_FUNCTION
  injectedPua x; // UNDEFINED_CLASS (and a use of the undefined name)
  injectedNamespace(); // UNDEFINED_FUNCTION
}
