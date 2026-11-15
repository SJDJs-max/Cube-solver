import * as C from '../src/cube.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const WHITE = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const NORMALS = { U:[0,1,0], D:[0,-1,0], F:[0,0,1], B:[0,0,-1], R:[1,0,0], L:[-1,0,0] };
function mulVec(m,v){return [m[0][0]*v[0]+m[0][1]*v[1]+m[0][2]*v[2],m[1][0]*v[0]+m[1][1]*v[1]+m[1][2]*v[2],m[2][0]*v[0]+m[2][1]*v[1]+m[2][2]*v[2]];}
const nameOf = n => Object.keys(NORMALS).find(f => NORMALS[f].every((v,i)=>v===n[i]));
for (const [label, alg] of [['P',"R B U B2 R2 U' F U'"], ['P+x2',"R B U B2 R2 U' F U' x2"], ['x2+A',"x2 R F D F2 R2 D' B D'"]]) {
  const st = C.applyAlg(C.solvedState(), scramble + ' ' + alg);
  const faces = WHITE.map(e => {
    const m = C.ROT24[st.erot[e]];
    return nameOf(mulVec(m, [0,1,0]));
  });
  console.log(label, 'white sticker faces', faces, 'positions', WHITE.map(e=>st.epos[e]));
}
