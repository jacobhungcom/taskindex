import { spawn } from 'node:child_process';
export function age(args, bytes) {
 return new Promise((resolve,reject)=>{
  const child=spawn('age',args,{stdio:['pipe','pipe','pipe']}),out=[],err=[];
  child.on('error',reject);child.stdout.on('data',b=>out.push(b));child.stderr.on('data',b=>err.push(b));
  child.stdin.on('error',()=>{});child.stdin.end(bytes);
  child.on('close',code=>code===0?resolve(Buffer.concat(out)):reject(Error(`age failed (${code}): ${Buffer.concat(err)}`)));
 });
}
