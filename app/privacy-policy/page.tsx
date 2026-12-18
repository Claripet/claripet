import type { Metadata } from "next";
import { LegalView } from "@/components/legal/LegalView";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Kebijakan Privasi ClariPet. Bagaimana kami mengumpulkan, menggunakan, dan melindungi informasi Anda.",
  alternates: { canonical: "/privacy-policy" },
  robots: {
    index: false,
    follow: true,
  },
};

export default function PrivacyPolicyPage() {
  return (
    <LegalView
      title="Kebijakan Privasi"
      intro="Di ClariPet, kami menghargai dan menjaga privasi setiap pelanggan. Kebijakan Privasi ini menjelaskan bagaimana kami mengumpulkan, menggunakan, menyimpan, dan melindungi informasi yang diberikan saat Anda menggunakan website maupun layanan ClariPet. Dengan menggunakan website ClariPet, Anda dianggap telah memahami dan menyetujui kebijakan yang dijelaskan di bawah ini."
      updated="Desember 2026"
      sections={[
        {
          heading: "Informasi Yang Kami Kumpulkan",
          body: [
            "Saat Anda melakukan pembelian, membuat akun, menghubungi kami, atau menggunakan layanan yang tersedia di website ClariPet, kami dapat mengumpulkan informasi seperti:",
            "• Nama lengkap\n• Nomor telepon\n• Alamat email\n• Alamat pengiriman\n• Informasi pesanan\n• Riwayat transaksi\n• Informasi akun pelanggan\n• Informasi profil hewan peliharaan yang disimpan secara sukarela oleh pelanggan\n• Informasi lain yang secara sukarela Anda berikan kepada kami",
            "Kami hanya mengumpulkan informasi yang diperlukan untuk menjalankan layanan dan meningkatkan pengalaman pelanggan.",
          ],
        },
        {
          heading: "Bagaimana Kami Menggunakan Informasi Anda",
          body: [
            "Informasi yang diberikan digunakan untuk:",
            "• Memproses dan mengirimkan pesanan\n• Mengelola akun pelanggan\n• Menyimpan riwayat transaksi dan pesanan\n• Menyediakan fitur My ClariPet\n• Memberikan layanan pelanggan\n• Menjawab pertanyaan atau permintaan bantuan\n• Mengirimkan informasi terkait pesanan\n• Mengirimkan informasi produk, promosi, atau pembaruan apabila pelanggan memberikan persetujuan\n• Meningkatkan pengalaman pengguna di website ClariPet\n• Meningkatkan kualitas produk dan layanan kami",
            "Kami tidak menggunakan informasi pelanggan untuk tujuan yang tidak berkaitan dengan operasional ClariPet.",
          ],
        },
        {
          heading: "Akun Pelanggan",
          body: [
            "Pelanggan yang membuat akun di website ClariPet dapat menyimpan informasi tertentu untuk mempermudah penggunaan layanan di masa mendatang, termasuk: Alamat pengiriman, Riwayat pesanan, Wishlist atau produk tersimpan, Informasi profil hewan peliharaan, dan Preferensi akun lainnya.",
            "Pelanggan bertanggung jawab untuk menjaga kerahasiaan informasi akun dan kata sandi yang digunakan.",
          ],
        },
        {
          heading: "Email dari ClariPet",
          body: [
            "Kami mengirim email yang berkaitan dengan akun dan pesanan Anda, seperti konfirmasi pendaftaran, bukti pembayaran, dan nomor resi.",
            "Saat ini kami tidak mengirim newsletter atau email promosi. Jika nanti tersedia, kami akan meminta persetujuan Anda terlebih dahulu, dan Anda dapat berhenti berlangganan kapan saja.",
          ],
        },
        {
          heading: "Pembayaran",
          body: [
            "Transaksi pembayaran yang dilakukan melalui website ClariPet diproses melalui penyedia layanan pembayaran pihak ketiga yang terpercaya.",
            "ClariPet tidak menyimpan informasi kartu kredit, kartu debit, maupun data pembayaran sensitif lainnya milik pelanggan.",
          ],
        },
        {
          heading: "Penggunaan Data Oleh Pihak Ketiga",
          body: [
            "Dalam menjalankan layanan, kami dapat membagikan informasi yang diperlukan kepada pihak ketiga tertentu, seperti penyedia layanan pembayaran, jasa pengiriman, dan penyedia layanan pemasaran atau analitik.",
            "Informasi yang dibagikan hanya sebatas yang diperlukan untuk menjalankan layanan tersebut. ClariPet tidak menjual, menyewakan, atau memperdagangkan data pribadi pelanggan kepada pihak lain.",
          ],
        },
        {
          heading: "Penggunaan Data Autentikasi Pihak Ketiga (Google OAuth)",
          body: [
            "ClariPet menawarkan opsi untuk masuk (login) atau mendaftar menggunakan akun Google Anda. Jika Anda memilih menggunakan metode ini, aplikasi kami akan meminta akses terbatas ke profil Google Anda:",
            "• Kami hanya mengumpulkan alamat email dan nama lengkap (profil dasar) Anda dari Google.",
            "• Data ini secara eksklusif digunakan untuk membuat akun pengguna di sistem kami, mengidentifikasi Anda saat masuk kembali, dan memfasilitasi komunikasi terkait pesanan Anda.",
            "• Kami tidak akan mengakses, menggunakan, atau membagikan kontak Anda, isi email, atau informasi akun Google lainnya.",
            "• Penggunaan informasi yang diterima dari Google API akan tunduk pada Persyaratan Layanan dan Kebijakan Privasi Google.",
            "Anda dapat membatalkan akses kami kapan saja melalui halaman pengaturan keamanan akun Google Anda.",
           ],
         },
        {
          heading: "Cookies dan Teknologi Serupa",
          body: [
            "Website ClariPet dapat menggunakan cookies dan teknologi serupa untuk menyimpan preferensi pengguna, mempermudah proses login, mengingat isi keranjang belanja, menganalisis penggunaan website, dan meningkatkan performa serta pengalaman pengguna.",
            "Pengguna dapat mengatur penggunaan cookies melalui pengaturan browser masing-masing. Namun, menonaktifkan cookies dapat memengaruhi fungsi tertentu pada website.",
          ],
        },
        {
          heading: "Keamanan Informasi",
          body: [
            "Kami berupaya menjaga keamanan informasi pelanggan dengan menerapkan langkah-langkah yang wajar untuk mencegah akses, penggunaan, perubahan, atau pengungkapan yang tidak sah.",
            "Meskipun demikian, tidak ada sistem yang dapat menjamin keamanan data secara mutlak. Oleh karena itu, pelanggan juga diharapkan menjaga kerahasiaan informasi akun dan data pribadinya.",
          ],
        },
        {
          heading: "Hak Pelanggan",
          body: [
            "Pelanggan berhak untuk:",
            "• Meminta salinan data pribadi yang kami simpan\n• Meminta koreksi atau pembaruan data yang tidak akurat\n• Meminta penghapusan akun dan data pribadi\n• Menarik persetujuan yang pernah diberikan\n• Menanyakan bagaimana data pribadi digunakan",
            "Setelah akun dihapus, catatan pesanan beserta nama dan alamat pengirimannya tetap kami simpan selama diwajibkan oleh peraturan yang berlaku, misalnya untuk pembukuan dan pajak.",
            "Untuk permintaan terkait data pribadi, pelanggan dapat menghubungi tim ClariPet melalui halaman Contact Us.",
          ],
        },
        {
          heading: "Perubahan Kebijakan Privasi",
          body: [
            "ClariPet berhak memperbarui Kebijakan Privasi ini dari waktu ke waktu apabila diperlukan. Perubahan akan berlaku sejak dipublikasikan pada website. Kami menyarankan pelanggan untuk meninjau halaman ini secara berkala.",
          ],
        },
        {
          heading: "Hubungi Kami",
          body: [
            "Apabila Anda memiliki pertanyaan mengenai Kebijakan Privasi ini atau penggunaan data pribadi Anda, silakan menghubungi tim ClariPet melalui informasi kontak yang tersedia pada halaman Contact Us. Terima kasih telah mempercayai ClariPet sebagai bagian dari perjalanan Anda dalam merawat hewan peliharaan kesayangan.",
          ],
        },
      ]}
    />
  );
}

