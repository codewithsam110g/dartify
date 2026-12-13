// Must FAIL analysis: a quoted member name, a string enum value and an export alias that try to
// declare a Dart name through their text must not declare it (DAR-013, CA-12).
import 'package:dc/hostile/main.dart';

void main() {
  quoted.injectedKey; // UNDEFINED_GETTER
  quoted.injectedKeyCR; // UNDEFINED_GETTER
  quoted.injectedKeyLS; // UNDEFINED_GETTER
  QuotedClass().injectedMember; // UNDEFINED_GETTER
  ConstMode.injectedConst; // UNDEFINED_GETTER
  ConstMode.injectedConstCR; // UNDEFINED_GETTER
  injectedAlias(); // UNDEFINED_FUNCTION
}
