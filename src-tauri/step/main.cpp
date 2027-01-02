#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <STEPControl_Reader.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <Poly_Triangulation.hxx>
#include <Message.hxx>
#include <Message_Messenger.hxx>
#include <Message_Printer.hxx>

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <iostream>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void writeCoordinate(float value) {
    std::uint32_t bits;
    std::memcpy(&bits, &value, sizeof(bits));
    const unsigned char bytes[] = {
        static_cast<unsigned char>(bits), static_cast<unsigned char>(bits >> 8),
        static_cast<unsigned char>(bits >> 16), static_cast<unsigned char>(bits >> 24)
    };
    std::fwrite(bytes, 1, sizeof(bytes), stdout);
}

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    try {
        Message::DefaultMessenger()->RemovePrinters(STANDARD_TYPE(Message_Printer));
        STEPControl_Reader reader;
        if (reader.ReadStream("model.step", std::cin) != IFSelect_RetDone) {
            std::fputs("Open CASCADE could not read the STEP file.", stderr);
            return 1;
        }
        if (reader.TransferRoots() == 0) {
            std::fputs("The STEP file contains no transferable shapes.", stderr);
            return 1;
        }
        // OCCT transfers STEP geometry to millimeters by default.
        const auto shape = reader.OneShape();
        BRepMesh_IncrementalMesh mesh(shape, 0.05, false, 0.3);
        if (!mesh.IsDone()) {
            std::fputs("Open CASCADE could not triangulate the STEP shapes.", stderr);
            return 1;
        }
        for (TopExp_Explorer faces(shape, TopAbs_FACE); faces.More(); faces.Next()) {
            const auto face = TopoDS::Face(faces.Current());
            TopLoc_Location location;
            const auto& triangles = BRep_Tool::Triangulation(face, location);
            if (triangles.IsNull()) continue;
            const auto& transform = location.Transformation();
            for (int i = 1; i <= triangles->NbTriangles(); ++i) {
                int a, b, c;
                triangles->Triangle(i).Get(a, b, c);
                if ((face.Orientation() == TopAbs_REVERSED) != transform.IsNegative()) {
                    std::swap(b, c);
                }
                for (const int node : {a, b, c}) {
                    const auto point = triangles->Node(node).Transformed(transform);
                    writeCoordinate(static_cast<float>(point.X()));
                    writeCoordinate(static_cast<float>(point.Y()));
                    writeCoordinate(static_cast<float>(point.Z()));
                }
            }
        }
        return std::fflush(stdout) == 0 ? 0 : 1;
    } catch (...) {
        return 1;
    }
}
