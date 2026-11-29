export function generateCompletion(shell) {
  const s = String(shell || '').toLowerCase();
  const flags = '--game --ram --java --json --sarif --share --flags --fail-on --no-color --quiet --mcp --version --help completion';
  if (s === 'bash') {
    return '_lagdoctor_completions() {\n  local cur="${COMP_WORDS[COMP_CWORD]}"\n  COMPREPLY=( $(compgen -W "' + flags + '" -f -- "$cur") )\n}\ncomplete -F _lagdoctor_completions lagdoctor\n';
  }
  if (s === 'zsh') {
    return '#compdef lagdoctor\n_arguments "*:options:(' + flags + ')"\n';
  }
  if (s === 'fish') {
    return 'complete -c lagdoctor -f\ncomplete -c lagdoctor -a "completion" -d "Print shell completion"\ncomplete -c lagdoctor -l flags -d "Print JVM ZGC/G1GC flags"\ncomplete -c lagdoctor -l sarif -d "Emit SARIF 2.1.0 report"\ncomplete -c lagdoctor -l share -d "Emit Markdown report"\ncomplete -c lagdoctor -l mcp -d "Run stdio MCP server"\n';
  }
  if (s === 'pwsh' || s === 'powershell') {
    return 'Register-ArgumentCompleter -Native -CommandName lagdoctor -ScriptBlock {\n  param($wordToComplete, $commandAst, $cursorPosition)\n  @(\'completion\',\'--flags\',\'--ram\',\'--java\',\'--game\',\'--json\',\'--sarif\',\'--share\',\'--no-color\',\'--mcp\',\'--help\') | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_, $_, \'ParameterValue\', $_) }\n}\n';
  }
  throw new Error('Unsupported shell "' + shell + '". Choose bash, zsh, fish, or pwsh.');
}
