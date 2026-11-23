// Must FAIL analysis (INSTANTIATE_ABSTRACT_CLASS): a protected constructor is
// not callable from outside the class hierarchy either (CA-16).
import 'package:dc/runtime/probe.dart';

void main() {
  final g = Guarded(1);
  print(g.n);
}
