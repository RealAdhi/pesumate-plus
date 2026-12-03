"""Generate synthetic course files for tests (no real PESU material).
Run: python3 scripts/make-fixtures.py   (needs reportlab, python-pptx, python-docx, pypdf)"""
import io, os, struct, zlib
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from pptx import Presentation
from pptx.util import Inches, Pt
from docx import Document
from pypdf import PdfReader, PdfWriter

OUT = os.path.join(os.path.dirname(__file__), '..', 'test', 'fixtures', 'files')
os.makedirs(OUT, exist_ok=True)


def png(w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))


def pdf(name, title, pages):
    c = canvas.Canvas(os.path.join(OUT, name), pagesize=landscape(A4))
    c.setTitle(title)
    for i, (head, lines) in enumerate(pages):
        c.setFont('Helvetica-Bold', 26)
        c.drawString(60, 520, head)
        c.setFont('Helvetica', 16)
        y = 470
        for ln in lines:
            c.drawString(80, y, ln)
            y -= 28
        c.setFont('Helvetica', 9)
        c.drawString(60, 30, f'{title} - page {i + 1}')
        c.showPage()
    c.save()


pdf('lecture1.pdf', 'Process Scheduling', [
    ('Process Scheduling', ['CPU scheduling decides which process runs next.', 'Goals: throughput, latency, fairness.']),
    ('FCFS and SJF', ['First-Come First-Served is simple but suffers convoy effect.', 'Shortest Job First minimises average waiting time.']),
    ('Round Robin', ['Each process gets a time quantum.', 'Quantum too small -> many context switches.']),
])
pdf('lecture2.pdf', 'Deadlocks', [
    ('Deadlocks', ['Four necessary conditions: mutual exclusion,', 'hold and wait, no preemption, circular wait.']),
    ("Banker's Algorithm", ['Avoids deadlock by checking safe states.']),
])
# Encrypted (owner password only, empty user password)
w = PdfWriter()
for p in PdfReader(os.path.join(OUT, 'lecture2.pdf')).pages:
    w.add_page(p)
w.encrypt(user_password='', owner_password='owner-secret', algorithm='AES-128')
with open(os.path.join(OUT, 'protected.pdf'), 'wb') as f:
    w.write(f)

with open(os.path.join(OUT, 'diagram.png'), 'wb') as f:
    f.write(png(120, 80, (0, 145, 205)))

# PPTX with title, bullets at 3 levels, image, table, notes, group shape
prs = Presentation()
s = prs.slides.add_slide(prs.slide_layouts[0])
s.shapes.title.text = 'Memory Management'
s.placeholders[1].text = 'Unit 3 - Operating Systems'
s.notes_slide.notes_text_frame.text = 'Welcome slide. Mention the syllabus.'

s = prs.slides.add_slide(prs.slide_layouts[1])
s.shapes.title.text = 'Paging'
tf = s.placeholders[1].text_frame
tf.text = 'Physical memory is split into frames'
for txt, lvl in [('Logical memory into pages', 0), ('Page size is a power of 2', 1), ('Typical: 4 KB', 2),
                 ('Page table maps pages to frames', 0), ('Stored in main memory', 1)]:
    p = tf.add_paragraph(); p.text = txt; p.level = lvl
s.notes_slide.notes_text_frame.text = 'Draw the address translation on the board.\nAsk about TLB.'

s = prs.slides.add_slide(prs.slide_layouts[5])
s.shapes.title.text = 'Address Translation Diagram'
s.shapes.add_picture(io.BytesIO(png(200, 120, (240, 120, 40))), Inches(1), Inches(2), Inches(4), Inches(2.4))
tb = s.shapes.add_textbox(Inches(5.5), Inches(2), Inches(3), Inches(1))
tb.text_frame.text = 'CPU -> MMU -> RAM'

s = prs.slides.add_slide(prs.slide_layouts[5])
s.shapes.title.text = 'Comparison: Paging vs Segmentation'
rows = [('Aspect', 'Paging', 'Segmentation'), ('Unit', 'Fixed-size page', 'Variable segment'), ('Fragmentation', 'Internal', 'External')]
tbl = s.shapes.add_table(3, 3, Inches(0.8), Inches(2), Inches(8), Inches(1.5)).table
for r, row in enumerate(rows):
    for c, v in enumerate(row):
        tbl.cell(r, c).text = v

s = prs.slides.add_slide(prs.slide_layouts[6])  # blank, grouped shapes, no title
grp = s.shapes.add_group_shape()
a = grp.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(1)); a.text_frame.text = 'Key takeaway: use the TLB'
b = grp.shapes.add_textbox(Inches(1), Inches(2), Inches(4), Inches(1)); b.text_frame.text = 'Hit ratio matters: α = 0.98 → fast'
prs.save(os.path.join(OUT, 'memory.pptx'))

# Small second deck (no notes)
prs = Presentation()
s = prs.slides.add_slide(prs.slide_layouts[1])
s.shapes.title.text = 'Virtual Memory'
s.placeholders[1].text_frame.text = 'Demand paging loads pages on first use'
prs.save(os.path.join(OUT, 'virtual.pptx'))

# DOCX
d = Document()
d.add_heading('Assignment 1: Scheduling', level=1)
d.add_paragraph('Answer all questions. Show your working.')
d.add_heading('Part A', level=2)
d.add_paragraph('Compute average waiting time for FCFS.', style='List Bullet')
d.add_paragraph('Repeat for SJF.', style='List Bullet 2')
t = d.add_table(rows=2, cols=2)
t.cell(0, 0).text = 'Process'; t.cell(0, 1).text = 'Burst'
t.cell(1, 0).text = 'P1'; t.cell(1, 1).text = '24'
d.add_picture(io.BytesIO(png(60, 40, (40, 160, 80))))
d.save(os.path.join(OUT, 'assignment.docx'))

# Legacy .ppt: minimal OLE2 header + stream name (enough for sniffing; not a valid deck)
ole = bytearray(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' + b'\x00' * 1016)
ole += 'PowerPoint Document'.encode('utf-16-le') + b'\x00' * 512
with open(os.path.join(OUT, 'legacy.ppt'), 'wb') as f:
    f.write(ole)
print('fixtures written to', os.path.abspath(OUT))
