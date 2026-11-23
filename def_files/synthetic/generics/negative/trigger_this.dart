// Must FAIL analysis (INVALID_ASSIGNMENT): `Gen<int>().clone()` is a `Gen<int>`,
// not a `Gen<String>` (CA-26).
import 'package:dc/generics/triggers.dart';

void main() {
  final Gen<String> wrong = Gen<int>().clone();
  print(wrong);
}
