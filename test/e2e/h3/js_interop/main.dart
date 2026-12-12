// End-to-end: the generated h3 bindings in dart:js_interop form (`--target js_interop`) against the real
// h3-js library; the same calls as ../main.dart. An `H3IndexInput` (`string | number[]`) is `JSAny?`, so a
// cell crosses with `.toJS`, and arrays arrive as `JSArray`. Expected output: ../main.expected, unchanged.
import 'dart:js_interop';

import 'package:e2e/h3/h3.dart';

void main() {
  final cell = latLngToCell(37.3615593, -122.0553238, 7);
  print(cell);
  print(getResolution(cell.toJS));
  print(isValidCell(cell.toJS));
  print(isValidCell('not-a-cell'.toJS));
  final center = cellToLatLng(cell.toJS).toDart;
  print(center.length);
  print(center[0].toDartDouble.toStringAsFixed(4));
  print(cellToParent(cell.toJS, 5));
  print(gridDisk(cell.toJS, 1).toDart.length);
  print(gridDistance(cell.toJS, gridDisk(cell.toJS, 2).toDart.last));
  print(cellToBoundary(cell.toJS).toDart.length);
  print(cellToBoundary(cell.toJS, true).toDart.first.toDart.length);
  print(getHexagonAreaAvg(7, km2).toStringAsFixed(3));
  print(isPentagon(cell.toJS));
  print(getBaseCellNumber(cell.toJS));
}
