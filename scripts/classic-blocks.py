"""
Blocks cut for this app, for the Classic tab of the icon library: solid shapes in a 200 x 200 square, with
white cuts that taper like a graver's. BLOCKS is read by make-classic-icons.py, which merges each into one path.
"""
import math
def cut(x1,y1,x2,y2,w=2.6,b=0):
    # a graver's stroke: pointed at both ends, thickest a third along; b bends it
    dx,dy=x2-x1,y2-y1;l=math.hypot(dx,dy) or 1;nx,ny=-dy/l,dx/l;mx,my=x1+dx*.4+nx*b,y1+dy*.4+ny*b
    return f'<path fill="#fff" d="M{x1:.1f} {y1:.1f}Q{mx+nx*w:.1f} {my+ny*w:.1f} {x2:.1f} {y2:.1f}Q{mx-nx*w:.1f} {my-ny*w:.1f} {x1:.1f} {y1:.1f}Z"/>'
def k(d): return f'<path d="{d}"/>'
def w(d): return f'<path fill="#fff" d="{d}"/>'
def st(d,wd,c='#000'): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{wd}" stroke-linecap="round" stroke-linejoin="round"/>'
BLOCKS = {}
# open book
b=k('M100 62C80 44 44 40 12 48V150C44 142 78 146 100 164C122 146 156 142 188 150V48C156 40 120 44 100 62Z')
b+=w('M94 68C76 55 46 51 21 56V139C46 134 76 139 94 151Z')+w('M106 68C124 55 154 51 179 56V139C154 134 124 139 106 151Z')
for i in range(8):
    y=68+i*9; b+=st(f'M30 {y-1}C50 {y-4} 72 {y+1} 86 {y+9}',2.6)+st(f'M170 {y-1}C150 {y-4} 128 {y+1} 114 {y+9}',2.6)
b+=k('M12 154C44 147 76 152 96 168H104C124 152 156 147 188 154V162C156 156 128 160 108 176H92C72 160 44 156 12 162Z')
BLOCKS['book']=('Open book','read story library',b)
# quill and inkwell
q=k('M176 8C130 14 92 44 78 92L66 140L72 142L84 112C128 112 170 70 176 8Z')
q+=st('M160 26C124 52 98 84 82 116',2.4,'#fff')
for i in range(9):
    t=i/9; x=152-t*62; y=34+t*62; q+=cut(x,y,x+4+14*(1-t),y+16+6*(1-t),1.5,2)+cut(x-3,y+2,x-20-4*(1-t),y+6,1.4,-2)
q+=k('M36 138H92V146L100 156C108 168 108 188 100 192H28C20 188 20 168 28 156L36 146Z')+w('M42 143H86V146H42Z')
for i in range(6): q+=cut(32+i*4,160+i*1.2,30+i*4.4,186,1.5,-2)
q+=cut(94,160,98,184,1.6,-2)
BLOCKS['quill']=('Quill and ink','write pen feather letter author',q)
# candle
c=k('M80 78C92 72 108 72 120 78V150H80Z')+k('M100 8C112 30 118 40 112 54C108 64 92 64 88 54C82 40 96 30 100 8Z')+w('M100 32C105 42 107 48 104 54C102 58 98 58 96 54C93 48 97 42 100 32Z')+st('M100 56V74',3)
c+=k('M44 150H156C156 172 132 182 116 184V190H84V184C68 182 44 172 44 150Z')+st('M150 160C172 150 184 170 168 178C160 182 150 180 146 172',6)
for i in range(4): c+=cut(108+i*3.4,82,107+i*3.4,146,1.3)
c+=w('M52 154H148V157H52Z')
for i in range(5): c+=cut(112+i*7,162,104+i*6,180-i*2.4,1.3)
for a in range(-150,-20,20):
    if abs(a+90)<12: continue
    r=math.radians(a); c+=k(f'M{100+34*math.cos(r):.1f} {44+34*math.sin(r):.1f}L{100+60*math.cos(r-.035):.1f} {44+60*math.sin(r-.035):.1f}L{100+60*math.cos(r+.035):.1f} {44+60*math.sin(r+.035):.1f}Z')
BLOCKS['candle']=('Candle','light flame night',c)
# key
e=k('M100 6C124 6 132 26 126 40C142 40 150 58 142 70C134 82 118 80 110 74V166H138V176H128V184H138V194H110V198H90V74C82 80 66 82 58 70C50 58 58 40 74 40C68 26 76 6 100 6Z')
e+=w('M100 16C112 16 116 30 108 38C104 42 96 42 92 38C84 30 88 16 100 16Z')+w('M74 49C82 48 90 54 88 62C84 71 72 72 67 64C64 57 67 50 74 49Z')+w('M126 49C118 48 110 54 112 62C116 71 128 72 133 64C136 57 133 50 126 49Z')
e+=w('M84 84H116V88H84Z')+st('M84 80H116M84 92H116',4)+cut(105,96,105,164,1.8)+cut(101,96,101,150,1)
BLOCKS['key']=('Key','lock door secret',e)
# hourglass
h=k('M44 10H156V26H44ZM44 174H156V190H44Z')+w('M50 15H150V17H50ZM50 179H150V181H50Z')+k('M52 26H60V174H52ZM140 26H148V174H140Z')
h+=k('M66 26H134C134 64 106 84 106 100C106 116 134 136 134 174H66C66 136 94 116 94 100C94 84 66 64 66 26Z')+w('M72 28H128C126 62 102 82 102 100C102 118 126 138 128 172H72C74 138 98 118 98 100C98 82 74 62 72 28Z')
h+=k('M80 58C92 54 108 54 120 58C114 72 102 84 101 98H99C98 84 86 72 80 58ZM99 98H101V148H99ZM100 142C112 152 124 160 127 172H73C76 160 88 152 100 142Z')
for i in range(4): h+=cut(106+i*4,152+i*4,108+i*4.6,170,1.2)+st(f'M{120-i*3} {34+i*3}V{50-i*1}',1.4)
BLOCKS['hourglass']=('Hourglass','time sand',h)
# skull
s=k('M100 14C146 14 172 44 172 84C172 104 166 114 158 122C154 128 156 136 150 142C144 146 136 146 132 148L130 178C122 186 78 186 70 178L68 148C64 146 56 146 50 142C44 136 46 128 42 122C34 114 28 104 28 84C28 44 54 14 100 14Z')
s+=w('M100 22C140 22 163 48 163 84C163 100 158 108 150 116C145 122 147 130 143 135C138 138 130 138 124 141L122 172C114 177 86 177 78 172L76 141C70 138 62 138 57 135C53 130 55 122 50 116C42 108 37 100 37 84C37 48 60 22 100 22Z')
s+=k('M52 92C52 78 66 74 78 78C90 82 92 94 88 106C84 116 68 118 60 112C54 108 52 100 52 92ZM148 92C148 78 134 74 122 78C110 82 108 94 112 106C116 116 132 118 140 112C146 108 148 100 148 92ZM100 110C106 118 110 126 108 132C104 134 102 130 100 126C98 130 96 134 92 132C90 126 94 118 100 110Z')
s+=st('M80 150C92 154 108 154 120 150',2.6)
for i in range(7): x=83+i*5.7; s+=st(f'M{x} 143V160',2.4)
for i in range(5): s+=st(f'M{44+i*4} {74-i*8}Q{48+i*4} {66-i*7} {58+i*5} {60-i*6}',1.6)
BLOCKS['skull']=('Skull','death bones gothic pirate',s)
# crown
o=k('M24 160L14 64L58 104L100 34L142 104L186 64L176 160Z')+k('M26 166H174V186H26Z')
for x,y in((14,58),(100,26),(186,58)): o+=f'<circle cx="{x}" cy="{y}" r="11"/><circle cx="{x-2}" cy="{y-2}" r="4" fill="#fff"/>'
o+=w('M32 171H168V174H32Z')+w('M34 152L27 88L60 118L100 52L140 118L173 88L166 152Z')+k('M40 146L34 104L62 128L100 68L138 128L166 104L160 146Z')
for i,x in enumerate((62,100,138)): o+=w(f'M{x} 120L{x+9} 133L{x} 146L{x-9} 133Z'.replace('120','122' if x!=100 else '100').replace('133','134' if x!=100 else '122').replace('146','144'))
BLOCKS['crown']=('Crown','king queen royal',o)
# sun with a face
u=''
for i in range(24):
    a=math.radians(i*15); r=94 if i%2==0 else 76; g=.10
    if i%2==0: u+=k(f'M{100+58*math.cos(a-g):.1f} {100+58*math.sin(a-g):.1f}L{100+r*math.cos(a):.1f} {100+r*math.sin(a):.1f}L{100+58*math.cos(a+g):.1f} {100+58*math.sin(a+g):.1f}Z')
    else: u+=f'<path d="M{100+58*math.cos(a-.06):.1f} {100+58*math.sin(a-.06):.1f}Q{100+70*math.cos(a-.14):.1f} {100+70*math.sin(a-.14):.1f} {100+88*math.cos(a+.03):.1f} {100+88*math.sin(a+.03):.1f}Q{100+72*math.cos(a+.06):.1f} {100+72*math.sin(a+.06):.1f} {100+58*math.cos(a+.08):.1f} {100+58*math.sin(a+.08):.1f}Z"/>'
u+='<circle cx="100" cy="100" r="54"/><circle cx="100" cy="100" r="49" fill="#fff"/>'
u+=st('M70 86Q80 78 90 86M110 86Q120 78 130 86',3)+k('M72 94Q81 87 90 94Q81 100 72 94ZM110 94Q119 87 128 94Q119 100 110 94Z')+st('M100 88C98 100 95 108 94 112Q100 117 106 112',2.6)+k('M82 125Q92 120 100 123Q108 120 118 125Q108 136 100 135Q92 136 82 125Z')+st('M86 126Q100 130 114 126',1.4,'#fff')
for i in range(9): a=math.radians(-50+i*13); u+=k(f'M{100+48*math.cos(a):.1f} {100+48*math.sin(a):.1f}L{100+(33+i%2*3)*math.cos(a):.1f} {100+(33+i%2*3)*math.sin(a):.1f}L{100+48*math.cos(a+.06):.1f} {100+48*math.sin(a+.06):.1f}Z')
BLOCKS['sun-face']=('Sun with a face','day summer light',u)
# moon with a face
m=k('M126 10C70 8 28 48 28 100C28 152 70 192 126 190C104 174 96 158 97 140C102 142 108 141 111 137L106 130L112 126L107 120L122 114C124 111 114 100 112 92C108 60 112 30 126 10Z')
m+=w('M108 18C64 24 37 58 37 100C37 142 64 176 108 183C92 168 88 152 90 132C96 135 101 135 102 134L97 129L103 125L98 118L112 111C106 104 103 98 103 92C99 62 100 40 108 18Z')
m+=st('M80 84Q90 78 98 84',3)+k('M80 92Q90 86 98 92Q90 97 80 92Z')
for i in range(15): a=math.radians(112+i*9.4); m+=k(f'M{108+77*math.cos(a):.1f} {100+84*math.sin(a):.1f}Q{108+62*math.cos(a+.05):.1f} {100+70*math.sin(a+.05):.1f} {108+(46+i%3*5)*math.cos(a+.1):.1f} {100+(54+i%3*4)*math.sin(a+.1):.1f}Q{108+64*math.cos(a+.1):.1f} {100+70*math.sin(a+.1):.1f} {108+77*math.cos(a+.055):.1f} {100+84*math.sin(a+.055):.1f}Z')
for x,y,r in((160,50,15),(152,112,10),(172,152,12)):
    m+=k('M'+'L'.join(f'{x+(r if i%2==0 else r*.36)*math.cos(math.radians(i*36-90)):.1f} {y+(r if i%2==0 else r*.36)*math.sin(math.radians(i*36-90)):.1f}' for i in range(10))+'Z')
BLOCKS['moon-face']=('Moon with a face','night stars crescent',m)
