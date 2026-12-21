// Finds people with Apple's Vision framework, offline: swift faces.swift <pictures...>
// Prints one JSON list per picture: faces first, then whole people, as [left, top, right, bottom] from 0 to 1.
import Vision
import ImageIO
for path in CommandLine.arguments.dropFirst() {
  let url = URL(fileURLWithPath: path), faces = VNDetectFaceRectanglesRequest(), people = VNDetectHumanRectanglesRequest()
  people.upperBodyOnly = false
  let info = CGImageSourceCopyPropertiesAtIndex(CGImageSourceCreateWithURL(url as CFURL, nil)!, 0, nil) as! [CFString: Any]
  let turned = CGImagePropertyOrientation(rawValue: info[kCGImagePropertyOrientation] as? UInt32 ?? 1)!
  try VNImageRequestHandler(url: url, orientation: turned).perform([faces, people])
  print([faces.results!.map(\.boundingBox), people.results!.map(\.boundingBox)].map { $0.map { [$0.minX, 1 - $0.maxY, $0.maxX, 1 - $0.minY] } })
}
