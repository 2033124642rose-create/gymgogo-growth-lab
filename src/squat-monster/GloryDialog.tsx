import {useEffect,useRef,type ReactNode} from 'react'

export default function GloryDialog({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDivElement>(null),closeRef=useRef(onClose);closeRef.current=onClose
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null
    const overflow=document.body.style.overflow;document.body.style.overflow='hidden'
    const node=ref.current!
    const elements=()=>Array.from(node.querySelectorAll<HTMLElement>('input,button:not(:disabled),[tabindex="0"]'))
    ;(node.querySelector<HTMLElement>('input')??elements()[0]??node).focus()
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeRef.current()}
      if(e.key==='Tab'){
        const list=elements(),first=list[0],last=list.at(-1)
        if(!node.contains(document.activeElement)){e.preventDefault();(e.shiftKey?last:first)?.focus();return}
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
      }
    }
    document.addEventListener('keydown',key,true)
    return()=>{document.removeEventListener('keydown',key,true);document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus()}
  },[])
  return <div className="glory-backdrop"><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="glory-dialog">
    <div className="glory-dialog-heading"><h2>{title}</h2><button type="button" aria-label="关闭荣耀墙窗口" onClick={onClose}>×</button></div>
    {children}
  </div></div>
}
