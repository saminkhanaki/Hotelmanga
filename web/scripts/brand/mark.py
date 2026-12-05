# HotelManga mark: an H and an M sharing one stem, drawn as manga panels / building windows.
OUTLINE = "0,0 24,0 24,34 50,34 50,0 85,36 120,0 120,90 96,90 96,40 85,52 74,40 74,90 50,90 50,56 24,56 24,90 0,90"
def windows(x, y, w, h, cols, rows, stroke, sw=1.1):
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="none" stroke="{stroke}" stroke-width="{sw}"/>'
    for i in range(1, cols): s += f'<line x1="{x+w*i/cols}" y1="{y}" x2="{x+w*i/cols}" y2="{y+h}" stroke="{stroke}" stroke-width="{sw}"/>'
    for j in range(1, rows): s += f'<line x1="{x}" y1="{y+h*j/rows}" x2="{x+w}" y2="{y+h*j/rows}" stroke="{stroke}" stroke-width="{sw}"/>'
    return s
def mark_body(line="#ffffff", pane="#ff3d9a", detail=True):
    """Returns SVG inner markup in a 0 0 120 90 box."""
    o = f'<polygon points="{OUTLINE}" fill="none" stroke="{line}" stroke-width="4" stroke-linejoin="miter" stroke-miterlimit="6"/>'
    P = lambda pts, f=False: f'<polygon points="{pts}" fill="{pane if f else "none"}" stroke="{pane}" stroke-width="2" stroke-linejoin="round"/>'
    s = o
    s += P("6,7 18,7 18,26 6,26")                       # H left, top panel
    s += P("6,64 18,64 18,83 6,83")                      # H left, bottom panel
    s += P("29,39 45,39 45,51 29,51", True)              # crossbar: solid pink panel
    s += windows(56, 30, 12, 30, 2, 3, line)              # shared stem: building windows
    s += P("56,65 68,65 68,83 56,83")
    s += P("70,26 83,39 83,45 70,32")                      # M left wing panel
    s += P("100,26 87,39 87,45 100,32")                    # M right wing panel
    s += windows(102, 46, 10, 30, 2, 3, line)             # M right stem windows
    s += P("102,80 112,80 112,83 102,83")
    return s
def svg_mark(line="#ffffff", pane="#ff3d9a", pad=6):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} {-pad} {120+2*pad} {90+2*pad}" role="img" aria-label="HotelManga">{mark_body(line,pane)}</svg>'
if __name__ == '__main__':
    open('mark-dark.svg','w').write(svg_mark())
    open('mark-light.svg','w').write(svg_mark('#1D3557','#e0245e'))
