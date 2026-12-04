import {pinyin} from 'pinyin-pro';
/** Latin names use word initials; Chinese names use each syllable's first letter. */
export function nameInitials(name:string){
 if(/^[A-Za-z\s.'-]+$/.test(name))return name.split(/[\s.'-]+/).filter(Boolean).map(v=>v[0]).join('').toUpperCase();
 return pinyin(name,{pattern:'first',type:'array',toneType:'none',surname:'head'}).join('').replace(/[^a-z]/gi,'').toUpperCase()||'待补姓名';
}
