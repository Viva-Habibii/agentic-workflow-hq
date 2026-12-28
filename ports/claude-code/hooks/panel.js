// Official Claude Code Mods surface. It does not access files or launch processes.
export function register(on) {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({name:'hq-panel', description:'Open the Agentic HQ companion guide'});
    } catch { /* older client does not support custom commands */ }
    return next(e);
  });
  on('command.run', {command:'hq-panel'}, async ($) => {
    try {
      const p = await $.ui.open({id:'agentic-hq-guide',title:'Agentic HQ',focus:true,rows:7,closeOnEscape:true});
      if (p.isPlaced) return {};
    } catch { /* pane unsupported on this client */ }
    return {text:'Agentic HQ: run /agentic-hq:office for the local browser companion. Metadata capture is opt-in.'};
  });
  on('ui.render', {component:'Pane'}, async ($, e, next) => {
    if (e.requestId !== 'agentic-hq-guide') return next(e);
    const {Box,Text} = $.ui.resolve(e);
    return Box({flexDirection:'column',children:[
      Text({bold:true,children:['Agentic Workflow HQ']}),
      Text({children:['Full animated office: /agentic-hq:office']}),
      Text({children:['Local only • metadata capture is opt-in']}),
      Text({children:['Brain notes require owner confirmation']})
    ]});
  });
  on('ui.render', {component:'BesidePrompt'}, async ($,e,next) => {
    if(typeof e.props.isWorking!=='boolean')return next(e);
    const value = 'HQ · Claude ' + (e.props.isWorking ? 'working' : 'idle');
    if (!Number.isFinite(e.props.maxColumns) || e.props.maxColumns < value.length) return next(e);
    return $.ui.resolve(e).Text({children:[value]});
  });
}
