using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security;
using System.Xml;
using System.Xml.Linq;

namespace Welfarego.Office.Launcher
{
    internal sealed class RecentDocument
    {
        internal readonly string Path;
        internal readonly string Name;
        internal readonly string Kind;

        internal RecentDocument(string path, string name, string kind)
        {
            Path = path;
            Name = name;
            Kind = kind;
        }
    }

    internal static class RecentDocuments
    {
        private const int Limit = 6;
        private const string PickListPath =
            "/org.openoffice.Office.Histories/Histories/org.openoffice.Office.Histories:HistoryInfo['PickList']";

        private static readonly XNamespace Registry = "http://openoffice.org/2001/registry";

        internal static IList<RecentDocument> Load()
        {
            string roamingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            if (String.IsNullOrEmpty(roamingDirectory))
                return new RecentDocument[0];

            string profileFile = Path.Combine(roamingDirectory, "WelfaregoOffice", "4", "user",
                "registrymodifications.xcu");
            return Load(profileFile);
        }

        internal static IList<RecentDocument> Load(string profileFile)
        {
            try
            {
                var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null };
                using (var input = new FileStream(profileFile, FileMode.Open, FileAccess.Read,
                    FileShare.ReadWrite | FileShare.Delete))
                using (var reader = XmlReader.Create(input, settings))
                {
                    return ReadPickList(XDocument.Load(reader));
                }
            }
            catch (IOException) { return new RecentDocument[0]; }
            catch (UnauthorizedAccessException) { return new RecentDocument[0]; }
            catch (SecurityException) { return new RecentDocument[0]; }
            catch (XmlException) { return new RecentDocument[0]; }
        }

        private static IList<RecentDocument> ReadPickList(XDocument configuration)
        {
            var filters = new Dictionary<string, string>(StringComparer.Ordinal);
            var order = new SortedDictionary<int, string>();
            foreach (XElement entry in configuration.Root.Elements("item"))
            {
                string location = (string)entry.Attribute(Registry + "path");
                if (location == PickListPath + "/ItemList")
                {
                    foreach (XElement node in entry.Elements("node"))
                    {
                        string address = (string)node.Attribute(Registry + "name");
                        if (!String.IsNullOrEmpty(address))
                            filters[address] = ReadProperty(node, "Filter");
                    }
                }
                else if (location == PickListPath + "/OrderList")
                {
                    foreach (XElement node in entry.Elements("node"))
                    {
                        int position;
                        string address = ReadProperty(node, "HistoryItemRef");
                        if (!String.IsNullOrEmpty(address) && Int32.TryParse((string)node.Attribute(Registry + "name"),
                            NumberStyles.None, CultureInfo.InvariantCulture, out position))
                            order[position] = address;
                    }
                }
            }

            var recent = new List<RecentDocument>(Limit);
            var seenPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string address in order.Values)
            {
                string path = ReadLocalPath(address);
                if (path == null || !seenPaths.Add(path))
                    continue;

                string filter;
                filters.TryGetValue(address, out filter);
                recent.Add(new RecentDocument(path, Path.GetFileName(path), GetKind(path, filter)));
                if (recent.Count == Limit)
                    break;
            }
            return recent;
        }

        private static string ReadProperty(XElement node, string name)
        {
            foreach (XElement property in node.Elements("prop"))
            {
                if ((string)property.Attribute(Registry + "name") == name)
                    return (string)property.Element("value");
            }
            return null;
        }

        private static string ReadLocalPath(string address)
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || !uri.IsFile || uri.IsUnc ||
                uri.Host.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0)
                return null;

            string path = uri.LocalPath;
            if (path.Length < 4 || path[1] != ':' || path[2] != Path.DirectorySeparatorChar ||
                path.IndexOf(':', 2) >= 0 || path.IndexOf('*') >= 0 || path.IndexOf('?') >= 0 ||
                path.IndexOfAny(Path.GetInvalidPathChars()) >= 0 ||
                String.IsNullOrEmpty(Path.GetFileName(path)))
                return null;

            return path;
        }

        private static string GetKind(string path, string filter)
        {
            switch (Path.GetExtension(path).ToLowerInvariant())
            {
                case ".doc": case ".docm": case ".docx": case ".dot": case ".dotm": case ".dotx":
                case ".fodt": case ".odt": case ".ott": case ".rtf": case ".txt":
                    return "document";
                case ".csv": case ".fods": case ".ods": case ".ots": case ".tsv":
                case ".xls": case ".xlsb": case ".xlsm": case ".xlsx": case ".xlt": case ".xltm": case ".xltx":
                    return "spreadsheet";
                case ".fodp": case ".odp": case ".otp": case ".pot": case ".potm": case ".potx":
                case ".pps": case ".ppsm": case ".ppsx": case ".ppt": case ".pptm": case ".pptx":
                    return "presentation";
                case ".fodg": case ".odg": case ".otg": case ".vsd": case ".vsdx":
                    return "drawing";
            }

            if (filter != null)
            {
                if (filter.StartsWith("writer", StringComparison.OrdinalIgnoreCase)) return "document";
                if (filter.StartsWith("calc", StringComparison.OrdinalIgnoreCase)) return "spreadsheet";
                if (filter.StartsWith("impress", StringComparison.OrdinalIgnoreCase)) return "presentation";
                if (filter.StartsWith("draw", StringComparison.OrdinalIgnoreCase)) return "drawing";
            }
            return "file";
        }
    }
}
