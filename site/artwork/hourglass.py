"""Procedural blown glass. Run with Blender in background mode, passing an output directory."""
import bpy
import math
import os
import random
import sys
from math import cos, sin, pi, exp, sqrt
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index("--") + 1:]
folder, size, samples = args[0], int(args[1]), int(args[2])
os.makedirs(folder, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
p = bpy.context.preferences.addons['cycles'].preferences
if sys.platform == "darwin":
    p.compute_device_type = 'METAL'
    p.get_devices()
    for device in p.devices:
        device.use = device.type == 'METAL'
    if any(d.use for d in p.devices):
        scene.cycles.device = 'GPU'
scene.cycles.samples = samples
scene.cycles.max_bounces = 14
scene.cycles.transmission_bounces = 12
scene.cycles.glossy_bounces = 6
scene.cycles.transparent_max_bounces = 10
scene.cycles.use_denoising = True
scene.cycles.sample_clamp_indirect = 6
scene.render.resolution_x = round(size * .83)
scene.render.resolution_y = size
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.use_persistent_data = True
scene.view_settings.view_transform = 'Khronos PBR Neutral'
scene.view_settings.exposure = 0
scene.world = bpy.data.worlds.new('Softbox')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.84,.81,.76,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = 1.1
random.seed(19)

def surface(name, color, rough, transmission=0, ior=1.5, absorb=None, density=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes['Principled BSDF']
    for key, value in {'Base Color': (*color, 1), 'Roughness': rough, 'IOR': ior, 'Transmission Weight': transmission}.items():
        n.inputs[key].default_value = value
    if absorb:
        v = m.node_tree.nodes.new('ShaderNodeVolumeAbsorption')
        v.inputs['Color'].default_value = (*absorb,1)
        v.inputs['Density'].default_value = density
        m.node_tree.links.new(v.outputs[0],m.node_tree.nodes['Material Output'].inputs['Volume'])
    return m

glass = surface('Borosilicate', (1,1,1),.017,1,1.47,(.49,.54,.57),.73)
blood = surface('Oxygenated', (.96,.005,.011), .056, .937, 1.347, (.875,.003,.008), 5.1)
bubble = surface('Air', (1,1,1),.045,1,.745)
rot = Matrix.Rotation(math.radians(11),4,'Y')
def point(o, at):
    o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()

def panel(place,w,h,power,tint=(1,1,1),angle=0):
    bpy.ops.mesh.primitive_plane_add(size=2,location=place)
    o=bpy.context.object
    o.scale=(w/2,h/2,1)
    point(o,(0,0,0))
    o.rotation_euler.rotate_axis('Z',math.radians(angle))
    mat=bpy.data.materials.new('Reflector')
    mat.use_nodes=True
    n=mat.node_tree.nodes.new('ShaderNodeEmission')
    n.inputs[0].default_value=(*tint,1)
    n.inputs[1].default_value=power
    mat.node_tree.links.new(n.outputs[0],mat.node_tree.nodes['Material Output'].inputs[0])
    o.data.materials.append(mat)
    o.visible_camera=False
    o.visible_shadow=False

panel((0,7,0),17,14,.98,(.98,.955,.89))
panel((-4,2,0),2.45,11,.018,angle=6)
panel((4,1,0),3.8,10,.009,angle=-10)
panel((.4,-5,0),8,10,.007)
panel((-4.5,-.1,0),3,11,.015)
panel((3.8,2,0),1.5,11,.005)
panel((-4,-3,1),.72,7,6.2,angle=-19)
panel((-3.4,-3.45,1),.16,6,7,angle=-19)
panel((3,-2.95,1),.42,8,7.5,angle=17)
panel((4.5,-1.6,0),.19,8,7,angle=12)
panel((-1.5,-4.9,3.8),5,.72,4,angle=50)
panel((0,0,6),11,11,.08)
panel((-2,1,5),5,2,3.1)
panel((1,1,-5),8,8,.64)
panel((4,4,-.45),.49,7,5)
bpy.ops.object.camera_add(location=(0,-15,2.4))
scene.camera=bpy.context.object
scene.camera.data.type='ORTHO'
scene.camera.data.ortho_scale=5.26
point(scene.camera,(0,0,0))

# Rotate each profile about the vessel axis, welding the seam. The inner
# and outer glass surfaces form one continuous shell around the cavity.
N=128
def lathe(name,rings,mat,sub=2):
    verts=[];faces=[]
    for i,ring in enumerate(rings):
        for j in range(N):
            a=2*pi*j/N
            r,z = ring(a) if callable(ring) else ring
            verts.append(rot @ Vector((r*cos(a),r*sin(a),z)))
            if i:
                k=i*N+j; l=i*N+(j+1)%N
                faces.append((k-N,l-N,l,k))
    faces.extend([list(range(N-1,-1,-1)),list(range(len(verts)-N,len(verts)))])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    mesh.polygons.foreach_set('use_smooth',[True]*len(mesh.polygons))
    if sub:
        obj.modifiers.new('Curvature','SUBSURF').levels=sub
        obj.modifiers[0].render_levels=sub
    return obj

outer=[(.115,0),(.117,.07),(.153,.15),(.25,.26),(.49,.46),(.83,.745),(1.085,1.01),(1.23,1.27),(1.27,1.56),(1.263,1.82),(1.202,2.05),(1.125,2.19),(1.045,2.247),(.955,2.262),(.87,2.245),(.69,2.234),(.14,2.235),(.03,2.235)]
inner=[(.052,0),(.058,.08),(.11,.19),(.217,.31),(.45,.51),(.79,.80),(1.035,1.06),(1.17,1.31),(1.21,1.56),(1.201,1.815),(1.14,2.02),(1.06,2.137),(.93,2.154),(.69,2.15),(.14,2.15),(.03,2.15)]
def reflect(v):
    return [(r,-z) for r,z in v[::-1]]
shell = reflect(outer)+outer[1:]+inner[::-1]+reflect(inner)[:-1][::-1]
lathe('Hourglass',shell,glass)

def radius(z):
    for (r1,z1),(r2,z2) in zip(inner,inner[1:]):
        if z1<=abs(z)<=z2:
            return r1+(r2-r1)*(abs(z)-z1)/(z2-z1)
    return 1.09

def line(h,a,dist=0):
    r=1.18
    for _ in range(6):
        z=(h+sin(math.radians(11))*cos(a)*r)/cos(math.radians(11))
        r=radius(z)-.013-dist
    return r,z

def fluid(upper,t):
    z=1.47 if upper else -1.945
    h=z + (.013 if upper else .008)*sin(2*pi*t)
    rings=[(.039,-.045),(.047,.015),(.052,.081),(.102,.19),(.206,.31),(.44,.51),(.776,.80),(1.02,1.06)] if upper else [(.2,-2.147),(.69,-2.146),(.925,-2.151)]
    base=1.06 if upper else -2.15
    def side(k):
        def sample(a):
            w=base+(line(h,a)[1]-base)*k
            return radius(w)-.018,w
        return sample
    def top(k):
        def sample(a):
            lim,_=line(h,a)
            r=lim*k
            z=(h+sin(math.radians(11))*cos(a)*r)/cos(math.radians(11))
            z+=.021*exp((k-1)*30)
            if upper:
                z+=.048*(.5*cos(a*3+2*pi*t)+sin(a+2*pi*t))*k
            else:
                # Ripples radiate from the point directly below the neck.
                d=sqrt((r*cos(a)-.375)**2+(r*sin(a))**2)
                z+=.043*sin(d*24-12*t)*exp(-6*(d-.72*t)**2)*sin(pi*t)
                z+=.158*exp(-d*d*98)*sin(2*pi*min(t,.5))**4
            return r,z
        return sample
    rings += [side(k) for k in (.22,.47,.71,.88,.97,1)]
    rings += [top(k) for k in ([.986,.91,.76,.56,.32,.08] if upper else [.986]+[i/32 for i in range(31,0,-1)])]
    return lathe('Reservoir' if upper else 'Splash',rings,blood,1)

def orb(loc,r,mat=blood,stretch=1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,radius=r,location=loc)
    o=bpy.context.object
    o.scale.z=stretch
    o.data.materials.append(mat)
    for f in o.data.polygons: f.use_smooth=True
    return o
for i in range(85):
    z=random.uniform(.38,1.38)
    a=random.random()*2*pi
    r=radius(z)*random.uniform(.71,.96)
    pos=rot @ Vector((r*cos(a),r*sin(a),z))
    if pos.z < 1.42:
        orb(pos,random.uniform(.009,.034),bubble)
for i in range(12):
    a=random.random()*2*pi
    z=-random.uniform(.8,1.56)
    r=radius(z)-.017
    orb(rot @ Vector((r*cos(a),r*sin(a),z)),random.uniform(.008,.035),blood,1.2)

frames=int(args[3]) if len(args)>3 else 1
for i in range(frames):
    t=i/frames if frames>1 else .817
    animated=[fluid(True,t),fluid(False,t)]
    # Repeating one second cycle of pendant drop growth, necking and free fall.
    growth=(t+.49)%1
    a=.041+.071*sqrt(growth)
    z=.035+.139*growth
    rings=[(.002,-z-a*1.18),(.69*a,-z-a*.83),(a,-z-a*.32),(a,-z+.23*a),(.72*a,-z+.75*a),(.049-.032*growth,-.044),(.047,.03),(.041,.083)]
    animated.append(lathe('Pendant',rings,blood,2))
    if t>=.51:
        f=(t-.51)/.49
        dz=.285+1.75*f*f
        animated.append(orb((-.02,0,-dz),.105,blood,1.34-.24*f))
        animated.append(orb((-.011,-.001,-dz+.209+.09*f),.039,blood,1.35))
    if 0<t<.52:
        for j in range(5):
            k=t/.52
            animated.append(orb((.32*cos(j*2.51)*k,.24*sin(j*2.51)*k,-1.94+(1.12+.5*sin(j))*k*(1-k)),.018+.006*cos(j),blood,1.4))
    scene.render.filepath=os.path.join(folder,"glass-%03d.png"%i)
    bpy.ops.render.render(write_still=True)
    for o in animated: bpy.data.objects.remove(o,do_unlink=True)
