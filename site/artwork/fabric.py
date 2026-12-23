"""Procedurally draped linen. Arguments after -- are the output folder, width and samples."""
import os
import sys
import bpy
import numpy as np
from numpy import sin, cos, exp


folder, size, samples = sys.argv[sys.argv.index("--")+1:]
os.makedirs(folder, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = int(samples)
scene.cycles.max_bounces = 3
scene.cycles.use_denoising = True
if sys.platform == 'darwin':
    gpu = bpy.context.preferences.addons['cycles'].preferences
    gpu.compute_device_type = 'METAL'
    gpu.get_devices()
    for device in gpu.devices:
        device.use = device.type == 'METAL'
    if any(d.use for d in gpu.devices):
        scene.cycles.device = 'GPU'
scene.render.resolution_x = int(size)
scene.render.resolution_y = int(size)*5//8
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.84,.84,.87,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .39

def softbox(x, y, z, power, diameter):
    bpy.ops.object.light_add(type='AREA',location=(x,y,z))
    box = bpy.context.object
    box.rotation_euler = (-box.location).to_track_quat('-Z','Y').to_euler()
    box.data.energy = power
    box.data.size = diameter

softbox(-6,5,6,2680,4.2)
softbox(9,7,6,940,5)
bpy.ops.object.camera_add(location=(0,0,9))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 16
N,M = 760,475
u,v = np.meshgrid(np.linspace(-.125,1.125,N),np.linspace(-.125,1.125,M))

# Pinch the sheet at the edges. Each fold has a broad crest and a narrow
# adjacent valley. Let the normals follow the puckering along its length.
def fold(d,w,h,a=0):
    r=d/w
    return h*(exp(-r**2) - .46*exp(-((r-1.16-a)/.57)**2))

p = u+.013*sin(12*v+5*u)+.021*sin(5*u-5*v)
q = v+.017*cos(9*u+v)+.012*sin(15*u-6*v)
z = .055*sin(7*p+q)*cos(9*q+2*p)
z += fold(q-.045-.53*p**2,.090,.59+.21*sin(p*8))
z += fold(q+.05-.44*p**2,.047,.34*(.8+.5*cos(11*p)))
z += fold(q-.157-.68*(p-.18)**2,.064,.23*(.6+.7*cos(p*10)))
z += fold(p-.87+.46*np.maximum(1-q,0)**1.25,.09,.7*q**2)
z += fold(p-.978+.22*(1-q),.047,.42*(.8+.5*sin(6*q)))
z += fold(p-1.06+.28*(1-q),.033,.27*(.9-.33*sin(8*q)))
z += fold(q-.85-.95*p,.105,.33)
z += fold(q-.835-.2*p-.13*sin(3*p),.11,.27*(1-u**2))
z += fold(p+.06-.4*(1-q)**2,.073,.34*np.exp(-((q-.04)*5)**2))
z += .003*sin(133*p+74*q+sin(33*q)*3)*cos(57*q-24*p) + .002*sin(145*q-39*p)*sin(134*p)
z += fold(p-.96+.23*(1-q)**2,.028,.24*q**2)
z += fold(q-.02-.46*(p+.24)**2,.034,.28*np.exp(-((p-.94)/.22)**2))
z += fold(q-.21-.67*(p-.3)**2,.026,.18*np.exp(-((p-.05)/.2)**2))
z += fold(q+.09-.30*p**2,.028,.15)
z += fold(q+.03-.41*p**2,.024,.14)
z += fold(q-.90-.2*sin(3*p),.038,.19)
z *= 1.28
xyz = np.stack([16*(u-.5),10*(v-.5),z],-1).reshape(-1,3)
indices = np.arange(N*M).reshape(M,N)[:-1,:-1].ravel()
quads = np.stack([indices,indices+1,indices+1+N,indices+N],-1)
mesh = bpy.data.meshes.new('Linen')
mesh.from_pydata(xyz.tolist(),[],quads.tolist())
cloth = bpy.data.objects.new('Fabric',mesh)
scene.collection.objects.link(cloth)
mesh.polygons.foreach_set('use_smooth',[True]*len(quads))
m = bpy.data.materials.new('Natural white')
m.use_nodes = True
n = m.node_tree.nodes['Principled BSDF']
n.inputs['Base Color'].default_value = (.92,.88,.805,1)
n.inputs['Roughness'].default_value = .78
n.inputs['Sheen Weight'].default_value = .38
cloth.data.materials.append(m)
scene.render.filepath = os.path.join(folder,'folds.png')
bpy.ops.render.render(write_still=True)
