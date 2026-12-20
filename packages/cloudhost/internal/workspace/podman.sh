# Installed under the mapped user's identity, never as guest root.
set -euo pipefail
umask 077
mkdir -p .local/lib/harness/{bin,plugins}
cd .local/lib/harness

cat >storage.conf <<'EOF'
[storage]
driver="vfs"

EOF
cat >containers.conf <<EOF
[containers]
cgroups="disabled"
[engine]
helper_binaries_dir=["$HOME/.local/lib/harness/bin","/usr/lib/podman","/usr/libexec/podman","/usr/bin"]
network_cmd_path="$HOME/.local/lib/harness/bin/slirp4netns"
cgroup_manager="cgroupfs"
events_logger="file"
runtime="crun"
[engine.runtimes]
crun=["$HOME/.local/lib/harness/bin/podcrun"]
[network]
netavark_plugin_dirs=["$HOME/.local/lib/harness/plugins"]
default_rootless_network_cmd="slirp4netns"
EOF

cat >bin/slirp4netns <<'EOF'
#!/bin/bash
set -eu

if [[ "$1" == --help || "$1" == --version ]]; then exec /usr/bin/slirp4netns "$@"; fi
params=()
while (( $# )); do
 case "$1" in
 -c|--enable-ipv6) ;;
 --mtu=*) params+=(--mtu=1500);;
 -r) shift; ready=$1;;
 --netns-type=path) path=$2; params+=("$1");;
 *) params+=("$1");;
 esac
 shift
done
/usr/bin/slirp4netns "${params[@]}" &
pid=$!
trap 'kill $pid 2>/dev/null || :' EXIT
for i in {1..80}; do
 if nsenter --net="$path" ip link show tap0 >/dev/null 2>&1; then break; fi
 sleep .025
done
nsenter --net="$path" sh -ec 'ip link set lo up; ip link set tap0 up; ip addr add 10.0.2.100/24 dev tap0; ip route add default via 10.0.2.2'
if [[ $path == */rootless-netns ]]; then
 unshare -n sleep infinity &
 keeper=$!
 trap 'kill $pid $keeper 2>/dev/null || :' EXIT
 sleep .1
 /usr/bin/slirp4netns --disable-host-loopback --enable-sandbox --enable-seccomp --mtu=1500 --netns-type=path "/proc/$keeper/ns/net" tap0 &
 extra=$!
 trap 'kill $pid $keeper $extra 2>/dev/null || :' EXIT
 for i in {1..80}; do
  if nsenter -t "$keeper" -n ip link show tap0 >/dev/null 2>&1; then break; fi
  sleep .025
 done
 nsenter -t "$keeper" -n sh -ec 'ip link set lo up; ip link set tap0 up; ip addr add 10.0.2.100/24 dev tap0; ip route add default via 10.0.2.2'
 echo "$keeper" > /home/tester/run/keeper
fi
printf 1 >&"$ready"
wait "$pid"
EOF

chmod +x bin/slirp4netns
cat >bin/podcrun <<'EOF'
#!/usr/bin/python3
import os,sys,json
a=sys.argv[1:]
if 'create' in a:
 d=a[a.index('--bundle')+1] if '--bundle' in a else os.getcwd()
 f=os.path.join(d,'config.json')
 with open(f) as h: obj=json.load(h)
 for mount in obj['mounts']:
  if mount['destination']=='/sys':
   mount.update(type='bind',source='/sys',options=['rbind','ro','nosuid','nodev','noexec'])
 opts=obj['linux'].get('sysctl',{})
 opts.pop('net.ipv4.ping_group_range',None)
 with open(f,'w') as h: json.dump(obj,h)
os.execv('/usr/bin/crun',['crun',*a])
EOF
chmod +x bin/podcrun


cat >compat.c <<'EOF'
#define _GNU_SOURCE
#include <sys/socket.h>
#include <linux/rtnetlink.h>
#include <dlfcn.h>
#include <string.h>
#include <stdlib.h>
ssize_t sendto(int fd,const void *buf,size_t len,int flags,const struct sockaddr *a,socklen_t al){
  static typeof(sendto)*orig;
  if (!orig) orig=dlsym(RTLD_NEXT,"sendto");
  struct sockaddr_nl addr={0}; socklen_t n=sizeof(addr);
  if(len>=NLMSG_LENGTH(sizeof(struct ifinfomsg)) && getsockname(fd,(struct sockaddr*)&addr,&n)==0 && addr.nl_family==AF_NETLINK){
    const struct nlmsghdr *hdr=buf;
    if(hdr->nlmsg_len==len && hdr->nlmsg_type==RTM_SETLINK && len==NLMSG_LENGTH(sizeof(struct ifinfomsg))){
      struct nlmsghdr *tmp=malloc(len);
      if(!tmp) return -1;
      memcpy(tmp,buf,len);
      tmp->nlmsg_type=RTM_NEWLINK;
      tmp->nlmsg_flags=NLM_F_REQUEST|NLM_F_ACK;
      ssize_t result=orig(fd,tmp,len,flags,a,al);
      free(tmp);
      return result;
    }
  }
  return orig(fd,buf,len,flags,a,al);
}
ssize_t send(int fd,const void *buf,size_t len,int flags){return sendto(fd,buf,len,flags,NULL,0);}
EOF
gcc -Wall -shared -fPIC compat.c -o bin/compat.so -ldl
cat >bin/netavark <<'EOF'
#!/usr/bin/python3
# Podman retains network definitions and IPAM. Route supported local IPv4
# bridges to the Netavark driver only when setting up or removing endpoints.
import os, sys, json, subprocess, re
args=sys.argv[1:]
exe='/usr/lib/podman/netavark'
if not any(s in ('setup','teardown') for s in args):
 os.execv(exe,[exe,*args])
if '--plugin-directory' not in args: args=['--plugin-directory','/home/tester/.local/lib/harness/plugins',*args]
request=json.load(sys.stdin)
for name,net in request['network_info'].items():
 if net['driver']!='bridge': continue
 if (net.get('ipv6_enabled') or len(net.get('subnets',[]))!=1 or
     net.get('options') not in (None,{}, {'isolate':'true'}) or net.get('routes') or net.get('network_dns_servers') or
     net['ipam_options']['driver']!='host-local' or
     not re.fullmatch(r'[a-f0-9]{64}',net['id'])):
  print(json.dumps({'error':'Unsupported bridge options in this gVisor test'}))
  sys.exit(1)
 if net.get('options') and open('/proc/sys/net/ipv4/ip_forward').read().strip()!='0':
  print(json.dumps({'error':'Isolated networks require forwarding off'}))
  sys.exit(1)
 net['driver']='gvisor'
 net['network_interface']='h'+net['id'][:10]
env=dict(os.environ,LD_PRELOAD='/home/tester/.local/lib/harness/bin/compat.so')
sys.exit(subprocess.run([exe,*args],input=json.dumps(request).encode(),env=env).returncode)
EOF
cat >plugins/gvisor <<'EOF'
#!/usr/bin/python3
import sys,os,json,ipaddress,subprocess as sp
op=sys.argv[1]
if op=='info':
 print(json.dumps({'version':'0.1.0','api_version':'1.0.0'}))
 sys.exit()
d=json.load(sys.stdin)
if op=='create':
 d['dns_enabled']=True
 d['ipam_options']={'driver':'host-local'}
 d['network_interface']='h'+d['id'][:10]
 if not d.get('subnets'): d['subnets']=[{'subnet':'10.75.0.0/24','gateway':'10.75.0.1'}]
 print(json.dumps(d));sys.exit()
n=d['network']; b=n['network_interface']; v='v'+d['container_id'][:7]+b[:5]; peer='p'+v[1:]
cfg=d['network_options']; name=cfg['interface_name']; ns=sys.argv[2]
ip=cfg['static_ips'][0]; subnet=n['subnets'][0]; gw=subnet['gateway']
prefix=str(ipaddress.ip_network(subnet['subnet']).prefixlen)
def run(*a,check=True):
 return sp.run(a,check=check,stdout=sp.PIPE,stderr=sp.PIPE,text=True)
def inside(*a): return run('nsenter','--net='+ns,'ip',*a).stdout
from pathlib import Path
import time, signal
state=Path('/home/tester/run')/b
state.mkdir(exist_ok=True)
hosts=state/'records'
hosts.mkdir(exist_ok=True)
record=hosts/(v+'.hosts')
dns=state/'dns.pid'
tap=state/(v+'.pid')
def launch(args,file):
 with open('/home/tester/run/services','a') as err:
  proc=sp.Popen(args,stdin=sp.DEVNULL,stdout=err,stderr=err,start_new_session=True)
  file.write_text(str(proc.pid))
  time.sleep(.12)
  if proc.poll()!=None: raise RuntimeError('service failed')
def notify(file,sig):
 if file.exists():
  try:
   pid=int(file.read_text())
   if pid>1 and Path('/proc/'+str(pid)+'/comm').read_text().strip() in ('dnsmasq','slirp4netns'):
    os.kill(pid,sig)
  except (FileNotFoundError,ProcessLookupError): pass
try:
 if op=='teardown':
  notify(tap,signal.SIGTERM); tap.unlink(missing_ok=True)
  record.unlink(missing_ok=True)
  run('ip','link','del',v,check=False)
  if not list(hosts.glob('*.hosts')):
   notify(dns,signal.SIGTERM); dns.unlink(missing_ok=True)
   run('ip','link','del',b,check=False)
  else: notify(dns,signal.SIGHUP)
  sys.exit()
 if run('ip','link','show',b,check=False).returncode:
  run('ip','link','add',b,'type','bridge')
  run('ip','addr','add',gw+'/'+prefix,'dev',b)
  run('ip','link','set',b,'up')
 run('ip','link','add',v,'type','veth','peer','name',peer)
 run('ip','link','set',v,'master',b)
 run('ip','link','set',v,'up')
 run('ip','link','set',peer,'netns',ns)
 inside('link','set',peer,'name',name)
 inside('link','set',name,'up')
 inside('addr','add',ip+'/'+prefix,'dev',name)
 record.write_text(ip+' '+' '.join([d['container_name']]+(cfg['aliases'] or []))+'\\n')
 if not dns.exists():
  launch(['/usr/sbin/dnsmasq','-k','--no-hosts','--no-resolv','--server=10.0.2.3','--bind-interfaces','--except-interface=lo','--listen-address='+gw,'--addn-hosts='+str(hosts),'--pid-file=','--user=root','--conf-file='],dns)
 else: notify(dns,signal.SIGHUP)
 if not n['internal'] and run('nsenter','--net='+ns,'ip','link','show','uplink',check=False).returncode:
  keeper=int(Path('/home/tester/run/keeper').read_text())
  launch(['/usr/bin/nsenter','-n','-t',str(keeper),'/usr/bin/slirp4netns','--disable-host-loopback','--enable-sandbox','--enable-seccomp','--mtu=1500','--netns-type=path',ns,'uplink'],tap)
  inside('link','set','uplink','up')
  inside('addr','add','10.0.2.100/24','dev','uplink')
  inside('route','add','default','via','10.0.2.2')
 mac=json.loads(inside('-j','link','show',name))[0]['address']
 print(json.dumps({'dns_search_domains':[],'dns_server_ips':[gw],'interfaces':{name:{'mac_address':mac,'subnets':[{'ipnet':ip+'/'+prefix,'gateway':gw}]}}}))
except sp.CalledProcessError as e:
 print(json.dumps({'error':str(e.cmd)+' '+e.stderr}));sys.exit(1)
EOF
chmod +x plugins/gvisor bin/netavark
