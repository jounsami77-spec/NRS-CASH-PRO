NRS CASH PRO - Private Codespaces Test

1. Open this repository branch in GitHub Codespaces.
2. Wait for npm run check to finish.
3. In the terminal, create the first admin account:

   read -rsp "Choose admin password: " INITIAL_ADMIN_PASSWORD
   echo
   export INITIAL_ADMIN_PASSWORD
   node bootstrap.js
   unset INITIAL_ADMIN_PASSWORD

4. Start the web server:

   npm start

5. Open forwarded port 3001 from the Ports tab.
6. Keep port visibility set to Private.

Database location: workspace data/ directory.
Do not connect production databases or production sync credentials.
