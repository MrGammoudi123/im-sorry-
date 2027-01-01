import subprocess,sys,time
from PIL import Image
def run(times,w,h,out):
    t0=time.time()
    p=subprocess.run(f"npx tsx src/rendering/export.ts --width {w} --height {h} --times {','.join(map(str,times))} | ./build/renderer",shell=True,capture_output=True)
    if p.returncode or len(p.stdout)<w*h*3: print(p.stderr.decode()[-3000:]); sys.exit(1)
    ims=[Image.frombytes('RGB',(w,h),p.stdout[i*w*h*3:(i+1)*w*h*3]) for i in range(len(p.stdout)//(w*h*3))]
    print(len(ims),'frames',round(time.time()-t0,1),'s')
    return ims
if __name__=='__main__':
    w=int(sys.argv[2]); h=w*16//9
    ts=[float(x) for x in sys.argv[1].split(',')]
    ims=run(ts,w,h,None)
    cols=min(len(ims),int(sys.argv[3]) if len(sys.argv)>3 else 4)
    sheet=Image.new('RGB',(cols*w,((len(ims)+cols-1)//cols)*h),(40,40,40))
    for i,im in enumerate(ims): sheet.paste(im,((i%cols)*w,(i//cols)*h))
    sheet.save('renders/stills.png')
