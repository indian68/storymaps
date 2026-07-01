const fs = require('fs');
const marked = require('marked');

// Setup marked to generate IDs for headings
const renderer = new marked.Renderer();
renderer.heading = function(obj) {
    // In marked v12+, heading receives a token object
    const text = obj.text;
    const level = obj.depth;

    // Generate a simple ID based on the text content
    let idText = text.toLowerCase().replace(/[^\w]+/g, '-');

    // For our specific usecase, we will manually match the expected IDs
    // to map precisely to what's in our sidebar.
    if (text.includes("1. Microsoft Teams")) {
        idText = "1-microsoft-teams-grundlagen-bis-expertenwissen";
    } else if (text.includes("2. Die Kombination")) {
        idText = "2-die-kombination-ms-teams-und-sharepoint";
    } else if (text.includes("3. Suchen und Finden")) {
        idText = "3-suchen-und-finden-suchfunktionen-in-m365";
    } else if (text.includes("4. Microsoft Copilot in Teams")) {
        idText = "4-microsoft-copilot-in-teams";
    } else if (text.includes("5. Weiterführende Links")) {
        idText = "5-weiterführende-links-und-ressourcen";
    }

    return `<h${level} id="${idText}">${text}</h${level}>\n`;
};
marked.use({ renderer: renderer });

// Read the Markdown file
const markdownString = fs.readFileSync('MS_Teams_SharePoint_Copilot_Handbuch.md', 'utf8');

// Convert to HTML
const htmlContent = marked.parse(markdownString);

// Create the final HTML structure
const finalHtml = `<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Microsoft 365 Handbuch: MS Teams, SharePoint und Copilot</title>
    <style>
        :root {
            --primary-color: #505c93; /* Teams purple */
            --secondary-color: #03787c; /* SharePoint teal */
            --bg-color: #f5f5f5;
            --text-color: #242424;
            --sidebar-bg: #ffffff;
            --border-color: #e0e0e0;
        }

        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            line-height: 1.6;
            color: var(--text-color);
            background-color: var(--bg-color);
            margin: 0;
            padding: 0;
            display: flex;
        }

        /* Sidebar styling for ToC */
        .sidebar {
            width: 300px;
            background-color: var(--sidebar-bg);
            height: 100vh;
            position: fixed;
            overflow-y: auto;
            border-right: 1px solid var(--border-color);
            padding: 20px;
            box-shadow: 2px 0 5px rgba(0,0,0,0.05);
        }

        .sidebar h2 {
            font-size: 1.2rem;
            color: var(--primary-color);
            border-bottom: 2px solid var(--primary-color);
            padding-bottom: 10px;
            margin-top: 0;
        }

        .sidebar ul {
            list-style: none;
            padding: 0;
            margin: 0;
        }

        .sidebar li {
            margin-bottom: 10px;
        }

        .sidebar a {
            text-decoration: none;
            color: var(--text-color);
            font-size: 0.95rem;
            display: block;
            padding: 5px 8px;
            border-radius: 4px;
            transition: background-color 0.2s;
        }

        .sidebar a:hover {
            background-color: rgba(80, 92, 147, 0.1);
            color: var(--primary-color);
        }

        /* Main content styling */
        .content {
            margin-left: 340px; /* sidebar width + padding */
            padding: 40px;
            max-width: 900px;
            background-color: white;
            min-height: 100vh;
            box-shadow: -2px 0 5px rgba(0,0,0,0.05);
        }

        h1, h2, h3, h4 {
            color: var(--primary-color);
            margin-top: 1.5em;
        }

        h1 {
            font-size: 2.5rem;
            border-bottom: 3px solid var(--primary-color);
            padding-bottom: 10px;
            margin-top: 0;
        }

        h2 {
            font-size: 1.8rem;
            border-bottom: 1px solid var(--border-color);
            padding-bottom: 5px;
        }

        h3 {
            font-size: 1.3rem;
            color: var(--secondary-color);
        }

        a {
            color: var(--primary-color);
            text-decoration: none;
        }

        a:hover {
            text-decoration: underline;
        }

        code {
            background-color: #f0f0f0;
            padding: 2px 6px;
            border-radius: 4px;
            font-family: Consolas, monospace;
            font-size: 0.9em;
        }

        ul, ol {
            padding-left: 25px;
        }

        li {
            margin-bottom: 8px;
        }

        hr {
            border: 0;
            height: 1px;
            background-color: var(--border-color);
            margin: 30px 0;
        }

        /* Responsive */
        @media (max-width: 800px) {
            body {
                flex-direction: column;
            }
            .sidebar {
                width: 100%;
                height: auto;
                position: relative;
                border-right: none;
                border-bottom: 1px solid var(--border-color);
                padding: 15px;
                box-sizing: border-box;
            }
            .content {
                margin-left: 0;
                padding: 20px;
                width: 100%;
                box-sizing: border-box;
            }
        }
    </style>
</head>
<body>

    <!-- Sidebar for interactive Table of Contents -->
    <nav class="sidebar">
        <h2>Inhaltsverzeichnis</h2>
        <ul>
            <li><a href="#1-microsoft-teams-grundlagen-bis-expertenwissen">1. Microsoft Teams</a></li>
            <li><a href="#2-die-kombination-ms-teams-und-sharepoint">2. Teams & SharePoint</a></li>
            <li><a href="#3-suchen-und-finden-suchfunktionen-in-m365">3. Suchfunktionen</a></li>
            <li><a href="#4-microsoft-copilot-in-teams">4. Microsoft Copilot</a></li>
            <li><a href="#5-weiterführende-links-und-ressourcen">5. Ressourcen & Links</a></li>
        </ul>
    </nav>

    <!-- Main Content Area -->
    <main class="content">
        ${htmlContent}
    </main>

    <!-- Smooth scrolling script -->
    <script>
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', function (e) {
                e.preventDefault();
                // Avoid using querySelector with ID starting with a number.
                // Using getElementById directly with the raw id text.
                const targetId = this.getAttribute('href').substring(1);
                const targetElement = document.getElementById(targetId);
                if (targetElement) {
                    targetElement.scrollIntoView({
                        behavior: 'smooth'
                    });
                }
            });
        });
    </script>
</body>
</html>`;

fs.writeFileSync('MS_Teams_SharePoint_Copilot_Handbuch.html', finalHtml);
console.log('HTML file successfully generated with IDs.');
