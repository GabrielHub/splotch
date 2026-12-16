using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Text;
using System.Diagnostics;

public static class LocalXbox {
    [StructLayout(LayoutKind.Sequential)]
    public struct State {
        public uint packet;
        public ushort buttons;
        public byte left, right;
        public short lx, ly, rx, ry;
    }
    [DllImport("xinput1_4.dll")]
    static extern uint XInputGetState(uint slot, out State state);

    public static void Run() {
        var clock = Stopwatch.StartNew();
        long[] check = new long[4];
        uint[] sequence = new uint[4];
        bool[] present = new bool[4];
        State[] values = new State[4];
        long last = -1000;
        while (true) {
            long now = clock.ElapsedMilliseconds;
            bool dirty = now - last >= 250;
            for (uint i=0; i<4; i++) {
                if (now < check[i]) continue;
                bool ready = XInputGetState(i, out values[i]) == 0;
                if (!ready) check[i] = now+600;
                dirty |= ready!=present[i] || (ready && sequence[i]!=values[i].packet);
                present[i]=ready;
                sequence[i]=values[i].packet;
            }
            if (dirty) {
                var output = new StringBuilder("[");
                for (int i=0; i<4; i++) {
                    if (!present[i]) continue;
                    State s = values[i];
                    if(output.Length>1) output.Append(",");
                    output.AppendFormat(System.Globalization.CultureInfo.InvariantCulture,"[{0},{1},{2},{3},{4},{5},{6},{7}]",i,s.buttons,s.left,s.right,s.lx,s.ly,s.rx,s.ry);
                }
                Console.WriteLine(output.Append("]").ToString());
                last = now;
            }
            Thread.Sleep(5);
        }
    }
}
