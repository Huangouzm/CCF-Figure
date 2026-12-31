import CoreGraphics
import ImageIO
import Foundation
import UniformTypeIdentifiers

// Draw the editor's three layers as a native, resolution-independent app mark.
@main struct Icon {
    static func main() throws {
        // ICNS chunks hold a four-byte tag, big-endian length and image data.
        // Write PNG variants directly so packaging also works in a headless shell.
        func chunk(_ tag: String, _ data: Data) -> Data {
            let length = withUnsafeBytes(of: UInt32(8 + data.count).bigEndian) { Data($0) }
            return Data(tag.utf8) + length + data
        }
        var icons = Data()
        for (size, normal, retina) in [(16, "icp4", "ic11"), (32, "icp5", "ic12"),
                                      (128, "ic07", "ic13"), (256, "ic08", "ic14"), (512, "ic09", "ic10")] {
            for (ratio, tag) in [(1, normal), (2, retina)] {
                let px = size * ratio
                let space = CGColorSpace(name: CGColorSpace.sRGB)!
                let c = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
                c.scaleBy(x: CGFloat(px) / 1024, y: CGFloat(px) / 1024)
                let rect = CGRect(x: 96, y: 100, width: 832, height: 832)
                let shell = CGPath(roundedRect: rect, cornerWidth: 186, cornerHeight: 186, transform: nil)
                c.saveGState()
                c.setShadow(offset: CGSize(width: 0, height: -19), blur: 32,
                            color: CGColor(gray: 0, alpha: 0.25))
                c.addPath(shell)
                c.fillPath()
                c.restoreGState()
                c.addPath(shell)
                c.clip()
                let gradient = CGGradient(colorSpace: space,
                    colorComponents: [0.58,0.48,1,1, 0.34,0.27,0.87,1, 0.22,0.16,0.64,1],
                    locations: [0,0.55,1], count: 3)!
                c.drawLinearGradient(gradient, start: CGPoint(x: 280, y: 932), end: CGPoint(x: 715, y: 100),
                                     options: [.drawsBeforeStartLocation,.drawsAfterEndLocation])
                c.setFillColor(CGColor(gray: 1, alpha: 1))
                c.setStrokeColor(CGColor(gray: 1, alpha: 1))
                c.setLineCap(.round)
                c.setLineJoin(.round)
                c.setLineWidth(46)
                func layer(_ y: CGFloat, closed: Bool) {
                    c.move(to: CGPoint(x: 254, y: y))
                    c.addLine(to: CGPoint(x: 512, y: y - 134))
                    c.addLine(to: CGPoint(x: 770, y: y))
                    if closed {
                        c.addLine(to: CGPoint(x: 512, y: y + 134))
                        c.closePath()
                        c.drawPath(using: .fillStroke)
                    } else {
                        c.strokePath()
                    }
                }
                layer(651, closed: true)
                layer(512, closed: false)
                layer(375, closed: false)
                let png = NSMutableData()
                let writer = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil)!
                CGImageDestinationAddImage(writer, c.makeImage()!, nil)
                guard CGImageDestinationFinalize(writer) else { throw CocoaError(.fileWriteUnknown) }
                icons += chunk(tag, png as Data)
            }
        }
        let destination = URL(fileURLWithPath: CommandLine.arguments[1])
        try chunk("icns", icons).write(to: destination)
        guard let source = CGImageSourceCreateWithURL(destination as CFURL, nil),
              CGImageSourceGetCount(source) >= 8, CGImageSourceCreateImageAtIndex(source, 0, nil) != nil
        else { throw CocoaError(.fileReadCorruptFile) }
    }
}
