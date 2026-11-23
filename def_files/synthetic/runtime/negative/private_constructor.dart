// Must FAIL analysis (INSTANTIATE_ABSTRACT_CLASS): TypeScript forbids
// `new Private()` (private constructor), so Dart gets no constructor (CA-16).
import 'package:dc/runtime/probe.dart';

void main() {
  final p = Private();
  print(p.x);
}
